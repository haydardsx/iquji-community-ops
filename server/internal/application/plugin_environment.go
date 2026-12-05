package application

import (
	"context"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func pluginEnvironmentRequirements(manifest plugins.Manifest) []plugins.EnvironmentRequirement {
	if manifest.ID == "iquops-health" {
		return nil
	}
	if len(manifest.EnvironmentRequirements) > 0 {
		return manifest.EnvironmentRequirements
	}
	// 兼容已有包：第三方及常驻插件都以 Swarm service 运行，无需依赖部署插件。
	items := []plugins.EnvironmentRequirement{{Capability: "container.runtime"}}
	if manifest.ID != "iquops-deploy" {
		items = append(items, plugins.EnvironmentRequirement{Capability: "container.orchestration"})
	}
	return items
}

func pluginEnvironmentVersionGuard(metrics domain.Object, manifest plugins.Manifest) error {
	for _, requirement := range pluginEnvironmentRequirements(manifest) {
		component := "docker"
		if requirement.Capability == "container.orchestration" {
			component = "swarm"
		}
		if metrics[component] == true && !requirement.AcceptsVersion(stringValue(metrics["dockerVersion"])) {
			return errors.New("PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT")
		}
	}
	return nil
}

func (r *Runtime) preparePluginEnvironment(ctx context.Context, task domain.Task, input ServerRuntimeExecutionInput, manifest plugins.Manifest) error {
	if manifest.ID == "iquops-deploy" || manifest.ID == "iquops-health" || !slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin"}, task.Action) {
		return nil
	}
	if r.ServerRuntimeExecutor == nil {
		return errors.New("SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED")
	}
	probe, err := r.refreshServerRuntimeAfterAction(ctx, input)
	if err != nil {
		return err
	}
	metrics := objectMapFromAny(probe["metrics"])
	if err = pluginEnvironmentVersionGuard(metrics, manifest); err != nil {
		return err
	}
	metrics, err = r.prepareSharedDocker(ctx, task, input, metrics)
	if err != nil {
		return err
	}
	// 共享集群只能通过专门的成员操作建立或变更，插件安装不隐式重建节点。
	for _, requirement := range pluginEnvironmentRequirements(manifest) {
		if requirement.Capability == "container.orchestration" && metrics["swarm"] != true {
			return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
		}
	}
	return pluginEnvironmentVersionGuard(metrics, manifest)
}

func pluginEnvironmentBindings(state domain.State, instance domain.Object) []domain.Object {
	manifest, err := pluginManifest(pluginPackage(state, stringValue(instance["packageId"])))
	if err != nil {
		return []domain.Object{}
	}
	serverID := stringValue(instance["serverId"])
	metrics := serverRuntimeMetrics(findObject(state.Servers, serverID))
	items := []domain.Object{}
	for _, requirement := range pluginEnvironmentRequirements(manifest) {
		component, scope := "docker", "server"
		resourceID := "server:" + serverID + ":docker"
		if requirement.Capability == "container.orchestration" {
			component, scope = "swarm", "cluster"
			resourceID = "server:" + serverID + ":swarm"
			if clusterID := stringValue(metrics["swarmClusterId"]); clusterID != "" {
				resourceID = "cluster:" + clusterID + ":swarm"
			}
		}
		status := sharedEnvironmentStatus(metrics, component)
		if status == "ready" && !requirement.AcceptsVersion(stringValue(metrics["dockerVersion"])) {
			status = "version_conflict"
		}
		items = append(items, domain.Object{"capability": requirement.Capability, "provider": "host", "scope": scope, "resourceId": resourceID, "serverId": serverID, "instanceId": instance["id"], "clusterId": stringValue(metrics["swarmClusterId"]), "status": status, "minimumVersion": requirement.MinimumVersion, "beforeVersion": requirement.BeforeVersion})
	}
	return items
}
