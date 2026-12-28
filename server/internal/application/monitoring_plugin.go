package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const monitoringPluginRuntime = "monitoring-agent"

func monitoringPluginBound(state domain.State, instance domain.Object) bool {
	agent := findObjectBy(state.MonitoringAgents, "serverId", stringValue(instance["serverId"]))
	return agent["pluginInstanceId"] == instance["id"] && stringValue(instance["id"]) != ""
}

// 原 Agent 卸载入口不能绕过已绑定插件的引用与生命周期检查。
func monitoringAgentRemovalGuard(state domain.State, serverID string) error {
	agent := findObjectBy(state.MonitoringAgents, "serverId", serverID)
	if findObject(state.PluginInstances, stringValue(agent["pluginInstanceId"])) != nil {
		return errors.New("PLUGIN_INSTANCE_IN_USE")
	}
	return nil
}

func monitoringPluginLegacyService(instance domain.Object) bool {
	health := objectMapFromAny(instance["health"])
	return health["legacyServiceRetained"] == true || health["runtimeKind"] != monitoringPluginRuntime && instance["status"] != "installing" && stringValue(instance["id"]) != ""
}

// 插件和旧入口共用启用流程。只有确认远端没有 Agent 才允许安装。
func (r *Runtime) enableProbedMonitoringAgent(ctx context.Context, input ServerRuntimeExecutionInput, lifecycle MonitoringAgentLifecycleExecutor, probe domain.Object) (domain.Object, error) {
	agent := objectMapFromAny(probe["agent"])
	if stringValue(input.Server["id"]) == "" || agent["serverId"] != input.Server["id"] {
		return nil, errors.New("MONITORING_AGENT_SERVER_MISMATCH")
	}
	switch agent["status"] {
	case "online":
		input.LogStep("agent", "adopt", "info", "已核验现有监控 Agent，沿用原安装与身份")
		return probe, nil
	case "stopped":
		input.LogStep("agent", "start", "info", "已核验现有监控 Agent，正在启用原服务")
		return lifecycle.SetMonitoringAgentRunning(ctx, input, true)
	case "not_installed":
		input.LogStep("agent", "install", "info", "未发现监控 Agent，正在安装")
		return r.ServerRuntimeExecutor.InstallMonitoringAgent(ctx, input)
	default:
		return nil, errors.New("MONITORING_AGENT_SERVICE_PROBE_FAILED")
	}
}

// 服务器监控复用独立 Agent，安装和接管沿用插件确认、Worker 与实例身份。
func (r *Runtime) executeMonitoringPlugin(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	if len(in.Config) != 0 {
		return nil, errors.New("PLUGIN_INPUT_INVALID")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	bound := monitoringPluginBound(state, in.Instance)
	if !bound && (task.Action == "stop_plugin" || task.Action == "uninstall_plugin") {
		// 未接管的旧实例仅操作自己的兼容服务，绝不停用独立 Agent。
		if r.BuiltinPluginExecutor == nil {
			return nil, errors.New("PLUGIN_BUILTIN_EXECUTOR_NOT_CONFIGURED")
		}
		return r.BuiltinPluginExecutor.Execute(ctx, in)
	}
	lifecycle, ok := r.ServerRuntimeExecutor.(MonitoringAgentLifecycleExecutor)
	if !ok {
		return nil, errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	base, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		return nil, err
	}
	if task.Action == "invoke_plugin_action" && (in.PluginAction != "status" || len(in.Arguments) != 0) {
		return nil, errors.New("PLUGIN_ACTION_UNDECLARED")
	}
	if task.Action == "uninstall_plugin" {
		result, err := r.ServerRuntimeExecutor.UninstallMonitoringAgent(ctx, base)
		if err != nil {
			return nil, err
		}
		if err = r.applyMonitoringAgentUninstallResult(context.WithoutCancel(ctx), task.TargetID, result); err != nil {
			return nil, err
		}
		return domain.Object{"status": "uninstalled"}, nil
	}
	if task.Action == "stop_plugin" {
		result, err := lifecycle.SetMonitoringAgentRunning(ctx, base, false)
		if err != nil {
			return nil, err
		}
		if err = r.persistMonitoringPluginAgent(ctx, in.Instance, result, "stopped"); err != nil {
			return nil, err
		}
		return monitoringPluginResult(in, result, "stopped", true), nil
	}
	probe, err := lifecycle.ProbeMonitoringAgent(ctx, base)
	if err != nil {
		return nil, err
	}
	if task.Action == "configure_plugin" || task.Action == "invoke_plugin_action" {
		status := firstNonEmptyString(stringValue(in.Instance["status"]), "running")
		if task.Action == "configure_plugin" && pluginRequiresApproval(in.Instance) {
			// 恢复实例重新授权后仍须单独启动，才能接管已有 Agent。
			status = "stopped"
		}
		return monitoringPluginResult(in, probe, status, bound), nil
	}
	if task.Action != "install_plugin" && task.Action != "start_plugin" && task.Action != "upgrade_plugin" {
		return nil, errors.New("PLUGIN_BUILTIN_OPERATION_UNSUPPORTED")
	}
	owner := stringValue(findObjectBy(state.MonitoringAgents, "serverId", task.TargetID)["pluginInstanceId"])
	if owner != "" && owner != in.Instance["id"] {
		return nil, errors.New("PLUGIN_INSTANCE_IN_USE")
	}
	if task.Action == "upgrade_plugin" {
		probe, err = r.ServerRuntimeExecutor.InstallMonitoringAgent(ctx, base)
	} else {
		probe, err = r.enableProbedMonitoringAgent(ctx, base, lifecycle, probe)
	}
	if err != nil {
		return nil, err
	}
	if err = r.applyMonitoringAgentInstallResult(context.WithoutCancel(ctx), task.TargetID, probe); err != nil {
		return nil, err
	}
	status := "running"
	if pluginPreservesStopped(in) {
		probe, err = lifecycle.SetMonitoringAgentRunning(ctx, base, false)
		if err != nil {
			return nil, err
		}
		status = "stopped"
	}
	if err = r.persistMonitoringPluginAgent(context.WithoutCancel(ctx), in.Instance, probe, status); err != nil {
		return nil, err
	}
	return monitoringPluginResult(in, probe, status, true), nil
}

func monitoringPluginResult(in PluginExecutionInput, probe domain.Object, status string, bound bool) domain.Object {
	agent := objectMapFromAny(probe["agent"])
	health := domain.Object{"status": "pending_configuration", "runtimeKind": "legacy-health", "agentStatus": agent["status"]}
	if bound {
		health["runtimeKind"] = monitoringPluginRuntime
		health["status"] = "unavailable"
		if agent["status"] == "online" {
			health["status"] = "healthy"
		} else if agent["status"] == "stopped" {
			health["status"] = "stopped"
		}
	}
	if monitoringPluginLegacyService(in.Instance) {
		health["legacyServiceRetained"] = true
	}
	return domain.Object{"status": status, "version": in.Manifest.Version, "health": health, "checkedAt": firstNonEmptyString(stringValue(probe["checkedAt"]), domain.Now())}
}

func (r *Runtime) persistMonitoringPluginAgent(ctx context.Context, instance, result domain.Object, status string) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		serverID, instanceID := stringValue(instance["serverId"]), stringValue(instance["id"])
		agent := findObjectBy(state.MonitoringAgents, "serverId", serverID)
		if agent == nil {
			return errors.New("MONITORING_AGENT_REPORT_INVALID")
		}
		if owner := stringValue(agent["pluginInstanceId"]); owner != "" && owner != instanceID {
			return errors.New("PLUGIN_INSTANCE_IN_USE")
		}
		agent["pluginInstanceId"], agent["updatedAt"], agent["lifecycleAt"] = instanceID, domain.Now(), domain.Now()
		if status == "stopped" {
			agent["status"] = "stopped"
			clearMonitoringPoll(agent)
		}
		applyServerRuntimeMetrics(state, serverID, objectMapFromAny(result["metrics"]))
		return nil
	})
}
