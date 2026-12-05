package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type frpsPluginStopper interface {
	StopFrps(context.Context, ServerRuntimeExecutionInput) error
}

// FRPS 插件复用既有服务；空闲的零副本状态表示可供隧道按需启用。
func (r *Runtime) executeFrpsPlugin(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	if len(in.Config) != 0 {
		return nil, errors.New("PLUGIN_INPUT_INVALID")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if task.Action == "stop_plugin" || task.Action == "uninstall_plugin" || task.Action == "upgrade_plugin" {
		if _, err = frpsUninstallImpact(state, task.TargetID); err != nil {
			return nil, err
		}
	}
	if task.Action == "upgrade_plugin" {
		if in.Instance["version"] == in.Manifest.Version {
			return nil, errors.New("PLUGIN_VERSION_UNCHANGED")
		}
		return nil, errors.New("FRPS_BUNDLED_UPGRADE_UNAVAILABLE")
	}
	if r.ServerRuntimeExecutor == nil || r.FrpsRuntimeExecutor == nil {
		return nil, errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	base := ServerRuntimeExecutionInput{Server: in.Server, SSHKey: in.SSHKey}
	status := "running"
	switch task.Action {
	case "install_plugin", "start_plugin":
		// InstallFrps 对已安装且归属一致的服务只回读，绝不更新其任务或端口。
		if _, err = r.executeFrpsRuntimeAction(ctx, task, true); err != nil {
			return nil, err
		}
	case "configure_plugin":
		if in.Instance["status"] == "stopped" {
			status = "stopped"
		}
	case "stop_plugin":
		stopper, ok := r.FrpsRuntimeExecutor.(frpsPluginStopper)
		if !ok {
			return nil, errors.New("FRPS_STOP_EXECUTOR_NOT_CONFIGURED")
		}
		if err = stopper.StopFrps(ctx, base); err != nil {
			return nil, err
		}
		status = "stopped"
	case "uninstall_plugin":
		_, err = r.executeFrpsRuntimeAction(ctx, task, false)
		return domain.Object{"status": "uninstalled"}, err
	case "invoke_plugin_action":
		if in.PluginAction != "status" || len(in.Arguments) != 0 {
			return nil, errors.New("PLUGIN_ACTION_UNDECLARED")
		}
		if in.Instance["status"] == "stopped" {
			status = "stopped"
		}
	default:
		return nil, errors.New("PLUGIN_BUILTIN_OPERATION_UNSUPPORTED")
	}
	probe, err := r.refreshServerRuntimeAfterAction(ctx, base)
	if err != nil {
		return nil, err
	}
	metrics := objectMapFromAny(probe["metrics"])
	if metrics["frps"] != true || metrics["frpsManagedPresent"] != true {
		return nil, errors.New("FRPS_PLUGIN_PROBE_FAILED")
	}
	remoteStatus := stringValue(metrics["frpsStatus"])
	if remoteStatus != "installed" && remoteStatus != "running" || status == "stopped" && remoteStatus != "installed" {
		return nil, errors.New("FRPS_PLUGIN_PROBE_FAILED")
	}
	health := domain.Object{"status": "healthy", "runtimeStatus": remoteStatus, "idle": remoteStatus == "installed", "service": metrics["frpsService"], "image": metrics["frpsImage"], "pluginVersion": in.Manifest.Version}
	return domain.Object{"status": status, "health": health, "checkedAt": domain.Now()}, nil
}

func (e *SystemServerRuntimeExecutor) StopFrps(ctx context.Context, in ServerRuntimeExecutionInput) error {
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return err
	}
	defer client.Close()
	nodeID, err := frpSwarmManagerNodeID(ctx, client)
	if err != nil {
		return err
	}
	service, err := inspectManagedFrps(ctx, client, nodeID)
	if err != nil {
		return err
	}
	if !service.Installed {
		return errors.New("FRPS_NOT_INSTALLED")
	}
	// 零副本已经是停用状态；运行代或遗留引用必须先走隧道停止清理。
	return frpsPluginIdleGuard(service)
}

func frpsPluginIdleGuard(service managedFrps) error {
	if service.Replicas != 0 || service.RunID != "" || service.labels["iquops.tunnelId"] != "" || service.labels["traefik.enable"] == "true" {
		return errors.New("FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL")
	}
	return nil
}

// 未接管的历史服务继续可用；一旦纳入插件生命周期，隧道必须尊重启停状态。
func frpsPluginTunnelGuard(state domain.State, serverID string) error {
	for _, instance := range state.PluginInstances {
		if instance["pluginId"] == "iquops-frps" && instance["serverId"] == serverID && instance["status"] != "running" {
			return errors.New("FRPS_PLUGIN_NOT_RUNNING")
		}
	}
	return nil
}
