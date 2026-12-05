package application

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

// MonitoringAgentRebindExecutor 仅执行经身份预检的 Agent 配置重绑定。
type MonitoringAgentRebindExecutor interface {
	PreviewMonitoringAgentRebind(context.Context, ServerRuntimeExecutionInput, string) (domain.Object, error)
	RebindMonitoringAgent(context.Context, ServerRuntimeExecutionInput, domain.Object, string, func(context.Context, domain.Object) error, func(context.Context, domain.Object) error) error
}

//go:embed monitoring_rebind.sh
var monitoringRebindScript string

func monitoringRebindHash(value any) string {
	data, _ := json.Marshal(value)
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func monitoringRebindFilesCommand() string {
	return "sha256sum " + shellQuote(monitoringAgentConfigPath) + " " + shellQuote(monitoringAgentBinaryPath) + " " + shellQuote(monitoringAgentUnitPath)
}

func (e *SystemServerRuntimeExecutor) PreviewMonitoringAgentRebind(ctx context.Context, in ServerRuntimeExecutionInput, oldID string) (domain.Object, error) {
	if stringValue(in.Server["sshHostFingerprint"]) == "" {
		return nil, errors.New("SSH_HOST_KEY_TRUST_REQUIRED")
	}
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return nil, err
	}
	defer client.Close()
	return previewRemoteMonitoringRebind(ctx, client, in, oldID)
}

func previewRemoteMonitoringRebind(ctx context.Context, client sshSessionClient, in ServerRuntimeExecutionInput, oldID string) (domain.Object, error) {
	if err := requireMonitoringAgentPlatform(ctx, client); err != nil {
		return nil, err
	}
	cfg, err := readRemoteMonitoringAgentConfig(ctx, client, oldID)
	if err != nil {
		return nil, err
	}
	if cfg == nil {
		return nil, errors.New("MONITORING_AGENT_NOT_INSTALLED")
	}
	if err = verifyMonitoringAgentUnit(ctx, client); err != nil {
		return nil, err
	}
	active, err := remoteOutput(ctx, client, "systemctl is-active iquops-monitoring-agent 2>/dev/null || true")
	if err != nil || active != "active" {
		return nil, errors.New("MONITORING_REBIND_LIVE_REPORT_REQUIRED")
	}
	// 校验正在运行的进程确实使用受管二进制，兼容 systemd 219 的 Key=value 输出。
	process := "pid=$(systemctl show --property=MainPID iquops-monitoring-agent | sed -n 's/^MainPID=//p'); test \"$pid\" -gt 0 && test " + shellQuote(monitoringAgentBinaryPath) + " -ef \"/proc/$pid/exe\""
	if _, err = remoteOutput(ctx, client, process); err != nil {
		return nil, errors.New("MONITORING_AGENT_SERVICE_OWNERSHIP_INVALID")
	}
	report, err := remoteMonitoringAgentReport(ctx, client)
	if err != nil {
		return nil, errors.New("MONITORING_AGENT_REPORT_UNAVAILABLE")
	}
	if report["serverId"] != oldID || stringValue(report["sampledAt"]) == "" {
		return nil, errors.New("MONITORING_AGENT_SERVER_MISMATCH")
	}
	files, err := remoteOutput(ctx, client, monitoringRebindFilesCommand())
	if err != nil || len(strings.Split(files, "\n")) != 3 {
		return nil, errors.New("MONITORING_REBIND_EVIDENCE_INVALID")
	}
	return domain.Object{"oldServerId": oldID, "serverId": in.Server["id"], "fingerprint": in.Server["sshHostFingerprint"], "files": files, "wasRunning": true, "version": cfg.Version}, nil
}

func monitoringRebindCommand(action, operationID string, evidence domain.Object) string {
	return "agent_dir=" + shellQuote(monitoringAgentRemoteDir) + "\nunit=" + shellQuote(monitoringAgentUnitPath) + "\noperation=" + shellQuote(monitoringRebindHash(operationID)) + "\naction=" + shellQuote(action) + "\nexpected_files=" + shellQuote(stringValue(evidence["files"])) + "\n" + monitoringRebindScript
}

func (e *SystemServerRuntimeExecutor) RebindMonitoringAgent(ctx context.Context, in ServerRuntimeExecutionInput, checkpoint domain.Object, operationID string, save func(context.Context, domain.Object) error, commit func(context.Context, domain.Object) error) error {
	if in.Server["sshHostFingerprint"] != checkpoint["fingerprint"] {
		return errors.New("MONITORING_REBIND_CHANGED")
	}
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return err
	}
	defer client.Close()
	phase := stringValue(checkpoint["phase"])
	if phase == "committed" {
		return remoteRun(ctx, client, monitoringRebindCommand("commit", operationID, checkpoint))
	}
	action := func(callCtx context.Context, action string) error {
		return remoteRun(callCtx, client, monitoringRebindCommand(action, operationID, checkpoint))
	}
	oldID, newID := stringValue(checkpoint["oldServerId"]), stringValue(in.Server["id"])
	// 旧检查点先恢复原配置；恢复失败保留检查点和资源锁，后续显式重试仍只恢复该事务。
	if phase == "prepared" || phase == "remote_changed" || phase == "recovery_required" {
		if err = action(ctx, "rollback"); err != nil {
			return errors.New("MONITORING_REBIND_RECOVERY_REQUIRED")
		}
		checkpoint["phase"] = "rolled_back"
		if err = save(ctx, checkpoint); err != nil {
			return err
		}
	}
	evidence, err := previewRemoteMonitoringRebind(ctx, client, in, oldID)
	if err != nil {
		return err
	}
	for _, field := range []string{"files", "fingerprint", "oldServerId", "serverId", "wasRunning"} {
		if evidence[field] != checkpoint[field] {
			return errors.New("MONITORING_REBIND_CHANGED")
		}
	}
	raw, err := remoteOutput(ctx, client, "cat "+shellQuote(monitoringAgentConfigPath))
	if err != nil {
		return errors.New("MONITORING_AGENT_CONFIG_READ_FAILED")
	}
	var config map[string]json.RawMessage
	if json.Unmarshal([]byte(raw), &config) != nil {
		return errors.New("MONITORING_AGENT_CONFIG_INVALID")
	}
	config["serverId"], _ = json.Marshal(newID)
	next, err := json.MarshalIndent(config, "", "  ")
	if err != nil {
		return err
	}
	checkpoint["phase"] = "prepared"
	if err = save(ctx, checkpoint); err != nil {
		return err
	}
	if err = action(ctx, "prepare"); err == nil {
		err = writeRemoteFileBytes(ctx, client, monitoringAgentRemoteDir+"/.pending-rebind/"+monitoringRebindHash(operationID)+"/new-config", next)
	}
	if err == nil {
		err = action(ctx, "activate")
	}
	if err == nil {
		checkpoint["phase"] = "remote_changed"
		err = save(ctx, checkpoint)
	}
	var report domain.Object
	if err == nil {
		report, err = waitForMonitoringAgentReport(ctx, client, newID)
	}
	if err == nil {
		if _, checkErr := readRemoteMonitoringAgentConfig(ctx, client, newID); checkErr != nil {
			err = checkErr
		}
	}
	if err == nil {
		err = commit(ctx, report)
	}
	if err == nil {
		checkpoint["phase"] = "committed"
		// 数据库提交已包含完成检查点；清理失败可沿用原操作重试，不回滚已提交身份。
		cleanupCtx, stopCleanup := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		_ = action(cleanupCtx, "commit")
		stopCleanup()
		return nil
	}
	if err.Error() == "MONITORING_REBIND_COMMIT_UNCERTAIN" {
		return err
	}
	recoveryCtx, stopRecovery := context.WithTimeout(context.WithoutCancel(ctx), 45*time.Second)
	defer stopRecovery()
	recoveryClient, reconnectErr := sshClient(recoveryCtx, in.Server, in.SSHKey)
	if reconnectErr == nil {
		defer recoveryClient.Close()
		reconnectErr = remoteRun(recoveryCtx, recoveryClient, monitoringRebindCommand("rollback", operationID, checkpoint))
	}
	if reconnectErr == nil {
		_, reconnectErr = waitForMonitoringAgentReport(recoveryCtx, recoveryClient, oldID)
	}
	if reconnectErr != nil {
		checkpoint["phase"] = "recovery_required"
		_ = save(recoveryCtx, checkpoint)
		return errors.New("MONITORING_REBIND_RECOVERY_REQUIRED")
	}
	checkpoint["phase"] = "rolled_back"
	if saveErr := save(recoveryCtx, checkpoint); saveErr != nil {
		return errors.New("MONITORING_REBIND_RECOVERY_REQUIRED")
	}
	return err
}

var _ MonitoringAgentRebindExecutor = (*SystemServerRuntimeExecutor)(nil)
var _ sshSessionClient = (*ssh.Client)(nil)
