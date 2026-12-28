package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type frpsPluginStopper interface {
	StopFrps(context.Context, ServerRuntimeExecutionInput) error
}

// FRPS 插件管理独立 Docker 容器，隧道运行时才给容器配置端口和运行参数。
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
		// 安装操作只创建待机容器；活动隧道由隧道执行器启动。
		if _, err = r.executeFrpsRuntimeAction(ctx, task, true); err != nil {
			return nil, err
		}
	case "configure_plugin":
		if pluginPreservesStopped(in) {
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
	health := domain.Object{"status": "healthy", "runtimeStatus": remoteStatus, "idle": remoteStatus == "installed", "container": metrics["frpsContainer"], "image": metrics["frpsImage"], "pluginVersion": in.Manifest.Version}
	return domain.Object{"status": status, "health": health, "checkedAt": domain.Now()}, nil
}

func (e *SystemServerRuntimeExecutor) StopFrps(ctx context.Context, in ServerRuntimeExecutionInput) error {
	client, err := sshClient(ctx, in.Server, in.SSHKey)
	if err != nil {
		return err
	}
	defer client.Close()
	container, err := inspectManagedFrpsContainer(ctx, client, stringValue(in.Server["id"]))
	if err != nil {
		return err
	}
	return frpsContainerIdleGuard(container)
}

// 隧道任务在排队和执行时都复核 FRPS 插件实例的运行状态。
func frpsPluginTunnelGuard(state domain.State, serverID string) error {
	if !legacyCapabilityEnabled(state, "tunnel-server") {
		return errors.New("FRPS_PLUGIN_NOT_RUNNING")
	}
	for _, instance := range state.PluginInstances {
		if instance["pluginId"] == "iquops-frps" && instance["serverId"] == serverID && instance["status"] == "running" && !pluginRequiresApproval(instance) {
			return nil
		}
	}
	return errors.New("FRPS_PLUGIN_NOT_RUNNING")
}
