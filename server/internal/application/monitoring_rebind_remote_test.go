package application

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func TestMonitoringRebindRemotePreservesConfigurationAndRestoresOnFailure(t *testing.T) {
	for _, scenario := range []string{"success", "report_failed", "commit_failed", "rollback_failed", "commit_uncertain"} {
		t.Run(scenario, func(t *testing.T) {
			var mu sync.Mutex
			original := `{"serverId":"old","token":"fixture-secret","port":9237,"version":"1","custom":{"keep":true}}`
			raw, uploaded, mutations := original, "", 0
			_, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
				mu.Lock()
				defer mu.Unlock()
				switch {
				case command == monitoringAgentPlatformCommand:
					return "supported", 0
				case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)), command == "cat "+shellQuote(monitoringAgentConfigPath):
					return raw, 0
				case strings.Contains(command, "--property=FragmentPath"):
					if strings.Contains(command, "--value") {
						t.Error("不兼容旧 systemd")
					}
					return "", 0
				case strings.Contains(command, "--property=MainPID"):
					return "", 0
				case strings.HasPrefix(command, "systemctl is-active "):
					return "active", 0
				case strings.Contains(command, "Authorization: Bearer $token"):
					id := "old"
					if raw != original && scenario != "report_failed" {
						id = "server"
					}
					return `{"serverId":"` + id + `","sampledAt":"2026-01-01T00:00:00Z"}`, 0
				case command == monitoringRebindFilesCommand():
					return "config-hash config\nbinary-hash binary\nunit-hash unit", 0
				case strings.Contains(command, "&& cat > "):
					data, err := io.ReadAll(input)
					if err != nil {
						t.Fatal(err)
					}
					uploaded = string(data)
					mutations++
					return "", 0
				case strings.Contains(command, "action='prepare'"):
					mutations++
					return "", 0
				case strings.Contains(command, "action='activate'"):
					raw = uploaded
					mutations++
					return "", 0
				case strings.Contains(command, "action='rollback'"):
					if scenario == "rollback_failed" {
						return "", 1
					}
					raw = original
					mutations++
					return "", 0
				case strings.Contains(command, "action='commit'"):
					mutations++
					return "", 0
				default:
					t.Error("执行了无关远端命令")
					return "", 1
				}
			})
			signer, err := ssh.ParsePrivateKey([]byte(key))
			if err != nil {
				t.Fatal(err)
			}
			server["sshHostFingerprint"] = ssh.FingerprintSHA256(signer.PublicKey())
			in := ServerRuntimeExecutionInput{Server: server, SSHKey: key}
			executor := NewSystemServerRuntimeExecutor()
			cp, err := executor.PreviewMonitoringAgentRebind(context.Background(), in, "old")
			if err != nil {
				t.Fatal(err)
			}
			if mutations != 0 {
				t.Fatal("预检写入远端")
			}
			var phases []string
			commit := func(context.Context, domain.Object) error {
				if scenario == "commit_uncertain" {
					return errors.New("MONITORING_REBIND_COMMIT_UNCERTAIN")
				}
				if scenario == "commit_failed" || scenario == "rollback_failed" {
					return errors.New("MONITORING_REBIND_CHANGED")
				}
				return nil
			}
			err = executor.RebindMonitoringAgent(context.Background(), in, cp, "test-operation", func(_ context.Context, value domain.Object) error {
				phases = append(phases, stringValue(value["phase"]))
				return nil
			}, commit)
			if scenario == "success" && err != nil || scenario != "success" && err == nil {
				t.Fatal("远端事务结果不符", err)
			}
			var got, want domain.Object
			_ = json.Unmarshal([]byte(uploaded), &got)
			_ = json.Unmarshal([]byte(original), &want)
			want["serverId"] = "server"
			if monitoringRebindHash(got) != monitoringRebindHash(want) {
				t.Fatal("重绑定修改了身份以外的配置")
			}
			if scenario == "report_failed" || scenario == "commit_failed" {
				if raw != original || phases[len(phases)-1] != "rolled_back" {
					t.Fatal("失败未恢复原配置")
				}
			}
			if scenario == "commit_uncertain" && (raw != uploaded || phases[len(phases)-1] != "remote_changed") {
				t.Fatal("提交结果未知时回滚了远端身份")
			}
			if scenario == "rollback_failed" && (err.Error() != "MONITORING_REBIND_RECOVERY_REQUIRED" || phases[len(phases)-1] != "recovery_required") {
				t.Fatal("恢复失败未保存检查点")
			}
		})
	}
}

func TestMonitoringRebindPreflightRejectsStoppedForeignOrUntrustedAgent(t *testing.T) {
	for _, scenario := range []string{"stopped", "foreign", "untrusted"} {
		t.Run(scenario, func(t *testing.T) {
			_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
				switch {
				case command == monitoringAgentPlatformCommand:
					return "supported", 0
				case strings.HasPrefix(command, "if [ -e "+shellQuote(monitoringAgentConfigPath)):
					id := "old"
					if scenario == "foreign" {
						id = "foreign"
					}
					return `{"serverId":"` + id + `","token":"fixture"}`, 0
				case strings.Contains(command, "--property=FragmentPath"):
					return "", 0
				case strings.HasPrefix(command, "systemctl is-active "):
					return "inactive", 0
				default:
					t.Error("不合格身份仍继续检查或变更")
					return "", 1
				}
			})
			if scenario != "untrusted" {
				signer, _ := ssh.ParsePrivateKey([]byte(key))
				server["sshHostFingerprint"] = ssh.FingerprintSHA256(signer.PublicKey())
			}
			_, err := NewSystemServerRuntimeExecutor().PreviewMonitoringAgentRebind(t.Context(), ServerRuntimeExecutionInput{Server: server, SSHKey: key}, "old")
			if err == nil {
				t.Fatal("未阻止缺少现场身份凭据的重绑定")
			}
		})
	}
}
