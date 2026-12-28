package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 仅显式批准的新实例进入创建计划；复用不改变既有实例的版本、权限或启停状态。
func tunnelFrpsPreparation(state domain.State, serverID string, requested bool) (domain.Object, error) {
	if !requested {
		return nil, nil
	}
	if !legacyCapabilityEnabled(state, "tunnel-server") {
		return nil, errors.New("FRPS_PLUGIN_NOT_RUNNING")
	}
	server := findObject(state.Servers, serverID)
	if server == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	for _, instance := range state.PluginInstances {
		if instance["serverId"] == serverID && instance["pluginId"] == "iquops-frps" {
			if instance["status"] != "running" || pluginRequiresApproval(instance) {
				return nil, errors.New("FRPS_PLUGIN_NOT_RUNNING")
			}
			return nil, nil
		}
	}
	// 显式请求安装时由预检与执行器核对目标机 Docker，无需集群。
	for _, pkg := range allPluginPackages(state) {
		if pkg["builtin"] != true {
			continue
		}
		manifest, err := pluginManifest(pkg)
		if err != nil {
			return nil, err
		}
		if manifest.ID == "iquops-frps" {
			return domain.Object{"serverId": serverID, "pluginId": manifest.ID, "packageId": pkg["id"], "packageSnapshot": pkg, "config": domain.Object{}, "permissions": manifest.Permissions, "hostBindings": []domain.Object{}}, nil
		}
	}
	return nil, errors.New("PLUGIN_PACKAGE_NOT_FOUND")
}

// 父任务持有服务器维护锁，子步骤使用同一租约和幂等安装身份。
func (r *Runtime) prepareTunnelFrps(ctx context.Context, task domain.Task) error {
	step := objectMapFromAny(task.Payload["prepareFrps"])
	if len(step) == 0 {
		return nil
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	run := domain.FindFrpTunnelRun(state.FrpTunnelRuns, task.TargetID)
	if run == nil || step["serverId"] != run.ServerID || stringValue(step["instanceId"]) == "" {
		return errors.New("FRP_DEPENDENCY_TARGET_CHANGED")
	}
	if run.Status == frpTunnelStatusCancelled || run.Status == frpTunnelStatusStopped {
		return nil
	}
	pkg := objectMapFromAny(step["packageSnapshot"])
	manifest, err := pluginManifest(pkg)
	if err != nil {
		return err
	}
	if pkg["builtin"] != true || manifest.ID != "iquops-frps" || routeRevision(pluginPackage(state, stringValue(pkg["id"]))) != routeRevision(pkg) {
		return errors.New("PLUGIN_PACKAGE_MISMATCH")
	}
	if len(task.QueueResources) == 0 || !domain.TaskResourceScopeMatches(state, task) {
		return errors.New("TASK_RESOURCE_SCOPE_CHANGED")
	}
	child := task
	child.Action, child.TargetKind, child.TargetID = "install_plugin", "server", run.ServerID
	child.Payload = cloneObject(step)
	if instance := findObject(state.PluginInstances, stringValue(step["instanceId"])); instance != nil && instance["installationOperationId"] == task.ID {
		if failed := failedPluginInstallation(state, instance); failed != nil && failed.ID == task.ID && pluginInstallationMatches(instance, child) {
			// 只重试该父任务自己创建且从未完成安装的实例，执行器继续校验配置和授权。
			child.Payload["retryInstallOperationId"] = failed.ID
		}
	}
	r.appendRuntimeMessage(task, "plugin", "prepare-frps", "info", "准备穿透实例，复用共享容器环境")
	if _, err = r.executePluginTask(ctx, child); err != nil {
		return err
	}
	r.appendRuntimeMessage(task, "plugin", "prepare-frps", "info", "穿透实例已就绪，继续创建隧道")
	return nil
}

// 重试优先回读已创建运行，不能被它自己占用的服务器槽位阻挡。
func (r *Runtime) reuseFrpTunnelCreation(ctx context.Context, serverID string) (map[string]any, error) {
	if _, ok := ctx.Value(taskRequestKey{}).(taskRequest); !ok {
		return nil, nil
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	var task domain.Task
	if reused, err := reuseTaskRequest(ctx, state, &task); err != nil {
		return nil, err
	} else if !reused {
		return nil, nil
	}
	run := domain.FindFrpTunnelRun(state.FrpTunnelRuns, task.TargetID)
	if task.Action != string(domain.TaskActionStartFrpTunnel) || run == nil || run.ServerID != serverID {
		return nil, errors.New("IDEMPOTENCY_KEY_CONFLICT")
	}
	tunnel := domain.FindFrpTunnel(state.FrpTunnels, run.TunnelID)
	if tunnel == nil {
		return nil, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	return map[string]any{"tunnel": r.publicFrpTunnel(*tunnel, state, 0), "run": publicFrpTunnelRun(*run), "task": domain.TaskResponse(task)}, nil
}
