package application

import (
	"context"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func pluginEnvironmentRequirements(manifest plugins.Manifest) []plugins.EnvironmentRequirement {
	return manifest.EnvironmentRequirements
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
	if len(manifest.EnvironmentRequirements) == 0 || !slices.Contains([]string{"install_plugin", "configure_plugin", "upgrade_plugin", "start_plugin"}, task.Action) {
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

	// 共享集群只能通过专门的成员操作建立或变更，插件安装不隐式重建节点。
	for _, requirement := range pluginEnvironmentRequirements(manifest) {
		if requirement.Capability == "container.runtime" && metrics["docker"] != true {
			return errors.New("SERVER_DOCKER_REQUIRED")
		}
		if requirement.Capability == "container.orchestration" && !pluginSwarmManagerAvailable(metrics) {
			return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
		}
	}
	return nil
}

func pluginSwarmManagerAvailable(metrics domain.Object) bool {
	// 探测结果未提供身份字段时，沿用 Docker 的可用状态。明确的非管理节点或未核验身份仍会阻断。
	role, verified := stringValue(metrics["swarmRole"]), stringValue(metrics["swarmVerificationStatus"])
	return metrics["swarm"] == true && metrics["swarmControlAvailable"] != false &&
		(role == "" || role == "manager") && (verified == "" || verified == "verified")
}

func instanceEnvironmentManifest(state domain.State, instance domain.Object) plugins.Manifest {
	id := stringValue(instance["packageId"])
	if id == "" {
		for _, manifest := range plugins.Builtins() {
			if manifest.ID == instance["pluginId"] {
				return manifest
			}
		}
		return plugins.Manifest{}
	}
	manifest, err := pluginManifest(findObject(catalogPackages(state), id))
	if err != nil || manifest.ID != instance["pluginId"] {
		return plugins.Manifest{}
	}
	return manifest
}

func instanceEnvironmentRequirements(instance domain.Object, manifest plugins.Manifest) ([]plugins.EnvironmentRequirement, bool) {
	known := manifest.ID != "" && manifest.ID == instance["pluginId"]
	if !known {
		return nil, known
	}
	return pluginEnvironmentRequirements(manifest), true
}

func pluginEnvironmentBindings(state domain.State, instance domain.Object) []domain.Object {
	return pluginEnvironmentBindingsForManifest(state, instance, instanceEnvironmentManifest(state, instance))
}

func pluginEnvironmentBindingsForManifest(state domain.State, instance domain.Object, manifest plugins.Manifest) []domain.Object {
	serverID := stringValue(instance["serverId"])
	metrics := serverRuntimeMetrics(findObject(state.Servers, serverID))
	items := []domain.Object{}
	requirements, known := instanceEnvironmentRequirements(instance, manifest)
	for _, requirement := range requirements {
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
		if !known {
			status = "unknown"
		} else if status == "ready" && !requirement.AcceptsVersion(stringValue(metrics["dockerVersion"])) {
			status = "version_conflict"
		} else if status == "ready" && component == "swarm" && !pluginSwarmManagerAvailable(metrics) {
			status = "unavailable"
		}
		items = append(items, domain.Object{"capability": requirement.Capability, "provider": "host", "scope": scope, "resourceId": resourceID, "serverId": serverID, "instanceId": instance["id"], "clusterId": stringValue(metrics["swarmClusterId"]), "status": status, "minimumVersion": requirement.MinimumVersion, "beforeVersion": requirement.BeforeVersion})
	}
	return items
}

func instanceUsesEnvironment(s domain.State, instance domain.Object, component string) bool {
	return manifestUsesEnvironment(instance, instanceEnvironmentManifest(s, instance), component)
}

func manifestUsesEnvironment(instance domain.Object, manifest plugins.Manifest, component string) bool {
	requirements, _ := instanceEnvironmentRequirements(instance, manifest)
	for _, req := range requirements {
		if component == "docker" || component == "swarm" && req.Capability == "container.orchestration" {
			return true
		}
	}
	return false
}
