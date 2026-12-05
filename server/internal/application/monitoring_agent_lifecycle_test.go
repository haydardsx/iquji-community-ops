package application

import (
	"context"
	"io"
	"strings"
	"testing"
)

func TestMonitoringAgentLifecycleWithoutDocker(t *testing.T) {
	active := false
	mutations := 0
	_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case command == monitoringAgentPlatformCommand:
			return "supported", 0
		case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)):
			return `{"serverId":"server","token":"fixture","version":"1.0","port":9137}`, 0
		case strings.Contains(command, "--property=FragmentPath"):
			return "", 0
		case command == "systemctl enable --now iquops-monitoring-agent":
			active = true
			mutations++
			return "", 0
		case command == "systemctl disable --now iquops-monitoring-agent":
			active = false
			mutations++
			return "", 0
		case strings.HasPrefix(command, "systemctl is-active "):
			if active {
				return "active", 0
			}
			return "inactive", 0
		case strings.Contains(command, "Authorization: Bearer $token"):
			return `{"serverId":"server","sampledAt":"2026-01-01T00:00:00Z"}`, 0
		default:
			t.Error("Agent 启停执行了不属于其生命周期的命令")
			return "", 1
		}
	})
	input := ServerRuntimeExecutionInput{Server: server, SSHKey: key}
	executor := NewSystemServerRuntimeExecutor()
	for _, running := range []bool{true, false} {
		result, err := executor.SetMonitoringAgentRunning(context.Background(), input, running)
		if err != nil {
			t.Fatal(err)
		}
		if objectMapFromAny(result["metrics"])["agent"] != running {
			t.Fatal("Agent 返回状态与实际运行状态不一致")
		}
		if !running && (objectMapFromAny(result["agent"])["status"] != "stopped" || result["monitoringReport"] != nil) {
			t.Fatal("停止态错误丢失安装状态或保留在线报告")
		}
	}
	if mutations != 2 {
		t.Fatal("重复执行了启停变更")
	}
}

func TestMonitoringAgentLifecycleRejectsUnownedOrMissingInstallation(t *testing.T) {
	for _, fixture := range []struct{ name, platform, config, expected string }{
		{"其他服务器", "supported", `{"serverId":"other","token":"fixture"}`, "MONITORING_AGENT_SERVER_MISMATCH"},
		{"缺少配置", "supported", "", "MONITORING_AGENT_NOT_INSTALLED"},
		{"不支持的平台", "unsupported", "", "MONITORING_AGENT_PLATFORM_UNSUPPORTED"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
				if command == monitoringAgentPlatformCommand {
					return fixture.platform, 0
				}
				if strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)) {
					return fixture.config, 0
				}
				t.Error("不合格安装仍被执行了变更")
				return "", 1
			})
			_, err := NewSystemServerRuntimeExecutor().SetMonitoringAgentRunning(context.Background(), ServerRuntimeExecutionInput{Server: server, SSHKey: key}, true)
			if err == nil || err.Error() != fixture.expected {
				t.Fatal("未阻止不合格的安装", err)
			}
		})
	}
}

func TestMonitoringAgentUpgradePreservesStoppedIdentity(t *testing.T) {
	uploaded := map[string]string{}
	client, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		switch {
		case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)):
			return `{"serverId":"server","token":"preserved-fixture","port":9237}`, 0
		case strings.Contains(command, "--property=FragmentPath"):
			return "", 0
		case strings.HasPrefix(command, "systemctl is-active "):
			return "inactive", 0
		case strings.Contains(command, "&& cat > "):
			body, err := io.ReadAll(input)
			if err != nil {
				t.Fatal(err)
			}
			uploaded[command] = string(body)
			return "", 0
		case strings.Contains(command, "Authorization: Bearer $token"):
			return `{"serverId":"server","sampledAt":"2026-01-01T00:00:00Z"}`, 0
		case command == monitoringAgentInstallDirectoryCommand(), strings.Contains(command, "action="):
			return "", 0
		default:
			t.Error("原位更新执行了非预期命令")
			return "", 1
		}
	})
	input := withServerRuntimeLogStep(ServerRuntimeExecutionInput{Server: server, SSHKey: key})
	if _, err := installMonitoringAgentFiles(context.Background(), client, input, []byte("new-binary"), "linux-amd64"); err != nil {
		t.Fatal(err)
	}
	if len(uploaded) != 2 {
		t.Fatal("停止态更新应仅上传二进制与服务定义")
	}
	for command, content := range uploaded {
		if strings.Contains(command, "new-config") || strings.Contains(content, "preserved-fixture") {
			t.Fatal("停止态更新覆盖了既有身份或认证材料")
		}
	}
}

func TestMonitoringAgentProbeRejectsMismatchedReport(t *testing.T) {
	client, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case command == monitoringAgentPlatformCommand:
			return "supported", 0
		case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)):
			return `{"serverId":"server","token":"fixture"}`, 0
		case strings.Contains(command, "--property=FragmentPath"):
			return "", 0
		case strings.HasPrefix(command, "systemctl is-active "):
			return "active", 0
		case strings.Contains(command, "Authorization: Bearer $token"):
			return `{"serverId":"other","sampledAt":"2026-01-01T00:00:00Z"}`, 0
		default:
			return "", 1
		}
	})
	result, err := probeRemoteMonitoringAgent(context.Background(), client, ServerRuntimeExecutionInput{Server: server})
	if err == nil || err.Error() != "MONITORING_AGENT_SERVER_MISMATCH" || result != nil {
		t.Fatal("不属于服务器的报告被当作正常实例", err)
	}
}

func TestMonitoringAgentUninstallVerifiesRemoteOwnership(t *testing.T) {
	for _, fixture := range []struct {
		name, config, presence, expected string
		unitStatus                       uint32
		remove                           bool
	}{
		{name: "本机安装", config: `{"serverId":"server","token":"fixture"}`, remove: true},
		{name: "其他服务器", config: `{"serverId":"other","token":"fixture"}`, expected: "MONITORING_AGENT_SERVER_MISMATCH"},
		{name: "服务被替换", config: `{"serverId":"server","token":"fixture"}`, unitStatus: 1, expected: "MONITORING_AGENT_SERVICE_OWNERSHIP_INVALID"},
		{name: "残缺安装", presence: "present", expected: "MONITORING_AGENT_INSTALLATION_INCOMPLETE"},
		{name: "已卸载重试", presence: "missing"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			removals := 0
			_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
				switch {
				case command == monitoringAgentPlatformCommand:
					return "supported", 0
				case command == monitoringAgentFilesCommand():
					return fixture.presence, 0
				case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)):
					return fixture.config, 0
				case strings.Contains(command, "--property=FragmentPath"):
					return "", fixture.unitStatus
				case command == monitoringAgentUninstallCommand():
					removals++
					return "", 0
				default:
					t.Error("卸载执行了非预期的远端命令")
					return "", 1
				}
			})
			result, err := NewSystemServerRuntimeExecutor().UninstallMonitoringAgent(t.Context(), ServerRuntimeExecutionInput{Server: server, SSHKey: key})
			if fixture.expected != "" {
				if err == nil || err.Error() != fixture.expected || result != nil {
					t.Fatal("未拒绝缺少所有权证据的安装", err)
				}
			} else if err != nil || objectMapFromAny(result["metrics"])["agent"] != false {
				t.Fatal("已验证卸载或幂等重试失败", err)
			}
			if removals > 1 || fixture.remove != (removals == 1) {
				t.Fatal("未按远端所有权决定是否执行删除")
			}
		})
	}
}
