package application

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// MonitoringAgentLifecycleExecutor 独立管理宿主 Agent，不要求容器环境可用。
type MonitoringAgentLifecycleExecutor interface {
	ProbeMonitoringAgent(context.Context, ServerRuntimeExecutionInput) (domain.Object, error)
	SetMonitoringAgentRunning(context.Context, ServerRuntimeExecutionInput, bool) (domain.Object, error)
}

type monitoringAgentConfig struct {
	ServerID        string `json:"serverId"`
	Token           string `json:"token"`
	Version         string `json:"version"`
	ProtocolVersion int    `json:"protocolVersion"`
	Port            int    `json:"port"`
}

const monitoringAgentPlatformCommand = "if [ \"$(uname -s)\" = Linux ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then printf supported; else printf unsupported; fi"

func requireMonitoringAgentPlatform(ctx context.Context, client sshSessionClient) error {
	output, err := remoteOutput(ctx, client, monitoringAgentPlatformCommand)
	if err != nil {
		return errors.New("MONITORING_AGENT_PLATFORM_PROBE_FAILED")
	}
	if output != "supported" {
		return errors.New("MONITORING_AGENT_PLATFORM_UNSUPPORTED")
	}
	return nil
}

// 配置只在当前调用内解析；认证材料不写入任务结果或错误信息。
func readRemoteMonitoringAgentConfig(ctx context.Context, client sshSessionClient, serverID string) (*monitoringAgentConfig, error) {
	if serverID == "" {
		return nil, errors.New("MONITORING_AGENT_SERVER_MISMATCH")
	}
	command := "if [ -e " + shellQuote(monitoringAgentConfigPath) + " ]; then cat " + shellQuote(monitoringAgentConfigPath) + "; fi"
	output, err := remoteOutput(ctx, client, command)
	if err != nil {
		return nil, errors.New("MONITORING_AGENT_CONFIG_READ_FAILED")
	}
	if output == "" {
		return nil, nil
	}
	var cfg monitoringAgentConfig
	if json.Unmarshal([]byte(output), &cfg) != nil || cfg.ServerID == "" || cfg.Token == "" || cfg.Port < 0 || cfg.Port > 65535 {
		return nil, errors.New("MONITORING_AGENT_CONFIG_INVALID")
	}
	if cfg.ServerID != serverID {
		return nil, errors.New("MONITORING_AGENT_SERVER_MISMATCH")
	}
	if cfg.ProtocolVersion == 0 {
		cfg.ProtocolVersion = 1
	}
	return &cfg, nil
}

func monitoringAgentFilesCommand() string {
	return "if [ -e " + shellQuote(monitoringAgentBinaryPath) + " ] || [ -e " + shellQuote(monitoringAgentConfigPath) + " ] || [ -e " + shellQuote(monitoringAgentUnitPath) + " ]; then printf present; else printf missing; fi"
}

func verifyMonitoringAgentUnit(ctx context.Context, client sshSessionClient) error {
	command := strings.Join([]string{
		"test -x " + shellQuote(monitoringAgentBinaryPath),
		"test -f " + shellQuote(monitoringAgentUnitPath),
		"test \"$(systemctl show --property=FragmentPath iquops-monitoring-agent | sed -n 's/^FragmentPath=//p')\" = " + shellQuote(monitoringAgentUnitPath),
		"grep -Fxq -- " + shellQuote("ExecStart="+monitoringAgentBinaryPath) + " " + shellQuote(monitoringAgentUnitPath),
	}, " && ")
	if _, err := remoteOutput(ctx, client, command); err != nil {
		return errors.New("MONITORING_AGENT_SERVICE_OWNERSHIP_INVALID")
	}
	return nil
}

// 本地绑定不是远端所有权凭据；删除前重新核对服务器身份和服务定义。
func verifyMonitoringAgentRemoval(ctx context.Context, client sshSessionClient, serverID string) (bool, error) {
	if err := requireMonitoringAgentPlatform(ctx, client); err != nil {
		return false, err
	}
	cfg, err := readRemoteMonitoringAgentConfig(ctx, client, serverID)
	if err != nil {
		return false, err
	}
	if cfg == nil {
		presence, err := remoteOutput(ctx, client, monitoringAgentFilesCommand())
		if err != nil || presence != "missing" {
			return false, errors.New("MONITORING_AGENT_INSTALLATION_INCOMPLETE")
		}
		return false, nil
	}
	if err := verifyMonitoringAgentUnit(ctx, client); err != nil {
		return false, err
	}
	return true, nil
}

func (e *SystemServerRuntimeExecutor) ProbeMonitoringAgent(ctx context.Context, input ServerRuntimeExecutionInput) (domain.Object, error) {
	client, err := sshClient(ctx, input.Server, input.SSHKey)
	if err != nil {
		return nil, err
	}
	defer client.Close()
	return probeRemoteMonitoringAgent(ctx, client, input)
}

func probeRemoteMonitoringAgent(ctx context.Context, client sshSessionClient, input ServerRuntimeExecutionInput) (domain.Object, error) {
	if err := requireMonitoringAgentPlatform(ctx, client); err != nil {
		return nil, err
	}
	serverID := stringValue(input.Server["id"])
	cfg, err := readRemoteMonitoringAgentConfig(ctx, client, serverID)
	if err != nil {
		return nil, err
	}
	if cfg == nil {
		presence, err := remoteOutput(ctx, client, monitoringAgentFilesCommand())
		if err != nil || presence != "missing" {
			return nil, errors.New("MONITORING_AGENT_INSTALLATION_INCOMPLETE")
		}
		return monitoringAgentProbeResult(serverID, nil, "not_installed", nil), nil
	}
	if err := verifyMonitoringAgentUnit(ctx, client); err != nil {
		return nil, err
	}
	active, err := remoteOutput(ctx, client, "systemctl is-active iquops-monitoring-agent 2>/dev/null || true")
	if err != nil {
		return nil, errors.New("MONITORING_AGENT_SERVICE_PROBE_FAILED")
	}
	if active == "inactive" {
		return monitoringAgentProbeResult(serverID, cfg, "stopped", nil), nil
	}
	if active != "active" {
		return nil, errors.New("MONITORING_AGENT_SERVICE_NOT_ACTIVE")
	}
	report, err := remoteMonitoringAgentReport(ctx, client)
	if err != nil {
		return nil, errors.New("MONITORING_AGENT_REPORT_UNAVAILABLE")
	}
	if report["serverId"] != serverID {
		return nil, errors.New("MONITORING_AGENT_SERVER_MISMATCH")
	}
	if stringValue(report["sampledAt"]) == "" {
		return nil, errors.New("MONITORING_AGENT_REPORT_INVALID")
	}
	return monitoringAgentProbeResult(serverID, cfg, "online", report), nil
}

func monitoringAgentProbeResult(serverID string, cfg *monitoringAgentConfig, status string, report domain.Object) domain.Object {
	agent := domain.Object{"serverId": serverID, "status": status, "version": "", "protocolVersion": 1, "capabilities": []string{"host"}}
	if cfg != nil {
		agent["version"], agent["protocolVersion"] = cfg.Version, cfg.ProtocolVersion
	}
	outcome := serverRuntimeCheckSkipped
	if status == "online" {
		outcome = serverRuntimeCheckSuccess
	}
	result := domain.Object{
		"agent": agent, "metrics": domain.Object{"ssh": true, "agent": status == "online"}, "checkedAt": domain.Now(),
		"checks": []domain.Object{serverRuntimeCheck("agent", outcome, status)},
	}
	if report != nil {
		result["monitoringReport"] = report
	}
	return result
}

func (e *SystemServerRuntimeExecutor) SetMonitoringAgentRunning(ctx context.Context, input ServerRuntimeExecutionInput, running bool) (domain.Object, error) {
	input = withServerRuntimeLogStep(input)
	client, err := sshClient(ctx, input.Server, input.SSHKey)
	if err != nil {
		return nil, err
	}
	defer client.Close()
	if err := requireMonitoringAgentPlatform(ctx, client); err != nil {
		return nil, err
	}
	serverID := stringValue(input.Server["id"])
	cfg, err := readRemoteMonitoringAgentConfig(ctx, client, serverID)
	if err != nil {
		return nil, err
	}
	if cfg == nil {
		return nil, errors.New("MONITORING_AGENT_NOT_INSTALLED")
	}
	if err := verifyMonitoringAgentUnit(ctx, client); err != nil {
		return nil, err
	}
	command := "systemctl disable --now iquops-monitoring-agent"
	if running {
		command = "systemctl enable --now iquops-monitoring-agent"
	}
	input.LogStep("agent", "lifecycle", "info", "正在调整监控 Agent 运行状态")
	if err := remoteRun(ctx, client, command); err != nil {
		return nil, errors.New("MONITORING_AGENT_SERVICE_CHANGE_FAILED")
	}
	if running {
		report, err := waitForMonitoringAgentReport(ctx, client, serverID)
		if err != nil {
			return nil, err
		}
		active, err := remoteOutput(ctx, client, "systemctl is-active iquops-monitoring-agent 2>/dev/null || true")
		if err != nil || active != "active" {
			return nil, errors.New("MONITORING_AGENT_SERVICE_NOT_ACTIVE")
		}
		return monitoringAgentProbeResult(serverID, cfg, "online", report), nil
	}
	result, err := probeRemoteMonitoringAgent(ctx, client, input)
	if err == nil && stringValue(objectMapFromAny(result["agent"])["status"]) != "stopped" {
		return nil, errors.New("MONITORING_AGENT_SERVICE_STOP_FAILED")
	}
	return result, err
}
