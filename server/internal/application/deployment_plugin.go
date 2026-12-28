package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 部署插件复用受控 Worker，实例代表服务器已纳管的编排能力，不安装额外守护进程。
func (r *Runtime) executeDeploymentPlugin(ctx context.Context, task domain.Task, in PluginExecutionInput) (domain.Object, error) {
	role := deploymentPluginRole(in.Config)
	if !objectOnlyContainsKeys(in.Config, "role") || role != "runtime" && role != "build" {
		return nil, errors.New("PLUGIN_INPUT_INVALID")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if task.Action == "uninstall_plugin" || task.Action == "stop_plugin" {
		if task.Action == "uninstall_plugin" {
			if err := deploymentPluginRemovalGuard(state, in.Instance); err != nil {
				return nil, err
			}
		}
		status := "stopped"
		if task.Action == "uninstall_plugin" {
			status = "uninstalled"
		}
		return domain.Object{"status": status, "health": domain.Object{"status": status}, "checkedAt": domain.Now()}, nil
	}
	if task.Action == "invoke_plugin_action" && in.PluginAction != "status" {
		return nil, errors.New("PLUGIN_ACTION_UNDECLARED")
	}
	if r.ServerRuntimeExecutor == nil {
		return nil, errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	base, err := r.serverRuntimeExecutionInput(ctx, stringValue(in.Server["id"]), task)
	if err != nil {
		return nil, err
	}
	probe, err := r.refreshServerRuntimeAfterAction(ctx, base)
	if err != nil {
		return nil, err
	}
	metrics := objectMapFromAny(probe["metrics"])
	if err = pluginEnvironmentVersionGuard(metrics, in.Manifest); err != nil {
		return nil, err
	}
	if metrics["docker"] != true {
		return nil, errors.New("SERVER_DOCKER_REQUIRED")
	}
	if role == "build" {
		metrics, err = r.prepareDeploymentBuild(ctx, task, base, metrics)
		if err != nil {
			return nil, err
		}
	}
	status := "running"
	if pluginPreservesStopped(in) {
		status = "stopped"
	}
	return domain.Object{"status": status, "version": in.Manifest.Version, "health": domain.Object{"status": "healthy", "role": role, "docker": true, "jenkins": metrics["jenkins"], "jenkinsBundleVersion": metrics["jenkinsBundleVersion"], "swarm": metrics["swarm"]}, "checkedAt": domain.Now()}, nil
}

func deploymentPluginRole(config domain.Object) string {
	return firstNonEmptyString(stringValue(config["role"]), "runtime")
}

// 已存在的受管 Jenkins 仅接管；缺失时才调用原安装流程，避免重建正在服务的构建器。
func (r *Runtime) prepareDeploymentBuild(ctx context.Context, task domain.Task, input ServerRuntimeExecutionInput, metrics domain.Object) (domain.Object, error) {
	if metrics["jenkinsStatus"] == "missing" && task.Action != "invoke_plugin_action" {
		install := task
		install.Action = string(domain.TaskActionInstallJenkins)
		install.TargetKind, install.TargetID = "server", stringValue(input.Server["id"])
		if _, err := r.executeInstallJenkins(ctx, install); err != nil {
			return nil, err
		}
		state, err := r.Store.LoadState(ctx)
		if err != nil {
			return nil, err
		}
		metrics = serverRuntimeMetrics(findObject(state.Servers, install.TargetID))
	}
	if metrics["jenkins"] != true {
		return nil, errors.New("JENKINS_POST_INSTALL_PROBE_FAILED")
	}
	if metrics["jenkinsBundleVersion"] != withManagedRuntimeDefaults(input).JenkinsBundleVersion {
		return nil, errors.New("JENKINS_APPLICATION_BUNDLE_UPDATE_REQUIRED")
	}
	return metrics, nil
}

func deploymentPluginRemovalGuard(state domain.State, instance domain.Object) error {
	if instance["pluginId"] != "iquops-deploy" {
		return nil
	}
	serverID := stringValue(instance["serverId"])
	// 服务现场和保留代际可以独立于配置与发布计划存在。
	if swarmPersistedDeploymentReference(state, serverID) {
		return errors.New("PLUGIN_INSTANCE_IN_USE")
	}
	for _, config := range state.ApplicationDeploymentConfigs {
		if applicationConfigReferencesServer(config, serverID) {
			return errors.New("PLUGIN_INSTANCE_IN_USE")
		}
	}
	for _, deployment := range state.Applications {
		for _, snapshot := range []domain.Object{deployedLocation(deployment), objectMapFromAny(deployment["runtimeSnapshot"])} {
			if applicationConfigReferencesServer(snapshot, serverID) || applicationConfigReferencesServer(objectMapFromAny(snapshot["config"]), serverID) {
				return errors.New("PLUGIN_INSTANCE_IN_USE")
			}
		}
		generations := objectMapFromAny(deployment["deploymentGenerations"])
		for _, field := range []string{"current", "previous", "pending"} {
			generation := objectMapFromAny(generations[field])
			if plan := findObject(state.ReleasePlans, stringValue(generation["id"])); plan != nil && applicationConfigReferencesServer(releasePlanRuntimeConfig(plan), serverID) {
				return errors.New("PLUGIN_INSTANCE_IN_USE")
			}
		}
	}
	return nil
}

// 创建和执行任务时都逐台核对，未安装实例的节点也必须明确拒绝。
func deploymentPluginGuard(state domain.State, config domain.Object) error {
	ids := serviceServerIDs(config)
	managerID, buildID := stringValue(config["deploymentManagerServerId"]), stringValue(config["buildServerId"])
	if managerID != "" && !containsString(ids, managerID) {
		ids = append(ids, managerID)
	}
	if buildID != "" && !containsString(ids, buildID) {
		ids = append(ids, buildID)
	}
	for _, id := range ids {
		if _, check := deploymentInstanceReadiness(state, id, id == buildID); !check.Passed {
			return errors.New(check.Code)
		}
	}
	return nil
}

func deploymentInstanceReadiness(state domain.State, serverID string, build bool) (domain.Object, runtimeReadinessCheck) {
	server := findObject(state.Servers, serverID)
	check := runtimeReadinessCheck{Code: "DEPLOYMENT_PLUGIN_NOT_RUNNING", Summary: "尚未安装部署实例", Target: serverResourceRef(server)}
	for _, instance := range state.PluginInstances {
		if instance["serverId"] != serverID || instance["pluginId"] != "iquops-deploy" || instance["status"] == "uninstalled" {
			continue
		}
		if instance["status"] != "running" || pluginRequiresApproval(instance) || state.PluginChoices["iquops-deploy"] != "" || state.PluginChoices[stringValue(instance["packageId"])] != "" {
			check.Summary = "部署实例未就绪，请检查运行状态和授权"
			return instance, check
		}
		if deploymentDriverUnavailable(server, instance, "container") {
			check.Summary = "部署实例的容器环境检查未通过"
			return instance, check
		}
		if build && deploymentPluginRole(objectMapFromAny(instance["config"])) != "build" {
			check.Code, check.Summary = "DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED", "尚未安装 Jenkins 构建器"
			return instance, check
		}
		check.Passed, check.Code, check.Summary = true, "DEPLOYMENT_PLUGIN_RUNNING", "部署实例已就绪"
		return instance, check
	}
	return nil, check
}

func deploymentDriverUnavailable(server, instance domain.Object, driver string) bool {
	for _, check := range objectSlice(objectMapFromAny(server["health"])["checks"]) {
		details := objectMapFromAny(check["details"])
		if details["pluginId"] == "iquops-deploy" && details["instanceId"] == instance["id"] && details["kind"] == "driver" && details["driver"] == driver {
			return details["state"] != "ready"
		}
	}
	return false
}

func pluginLifecycleRemovalGuard(state domain.State, instance domain.Object, action string) error {
	if action == "uninstall_plugin" && instance["pluginId"] == "iquops-health" && monitoringPluginBound(state, instance) && monitoringPluginLegacyService(instance) {
		// 接管只绑定独立 Agent；旧协调服务仍登记在同一实例，不能随卸载丢失归属。
		return errors.New("MONITORING_LEGACY_SERVICE_RETAINED")
	}
	if action == "stop_plugin" && instance["pluginId"] == "iquops-deploy" {
		return nil
	}
	return pluginRemovalGuard(state, instance)
}
