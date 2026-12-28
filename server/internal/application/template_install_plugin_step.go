package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 复用实例必须与确认时冻结的身份、版本和授权一致，不能仅凭运行状态跳过核验。
func validateTemplatePluginStep(state domain.State, step domain.Object) (bool, error) {
	pkg := objectMapFromAny(step["packageSnapshot"])
	manifest, err := pluginManifest(pkg)
	if err != nil {
		return false, err
	}
	current := pluginPackage(state, stringValue(pkg["id"]))
	if current == nil || current["digest"] != pkg["digest"] || routeRevision(current["manifest"]) != routeRevision(pkg["manifest"]) || step["pluginId"] != manifest.ID || pkg["id"] != manifest.ID+"@"+manifest.Version {
		return false, errors.New("PLUGIN_PACKAGE_MISMATCH")
	}
	instance := findObject(state.PluginInstances, stringValue(step["instanceId"]))
	if instance == nil {
		return false, nil
	}
	if pluginRequiresApproval(instance) {
		return false, errors.New("PLUGIN_PERMISSION_REQUIRED")
	}
	if instance["serverId"] != step["serverId"] || instance["pluginId"] != manifest.ID || instance["packageId"] != pkg["id"] || instance["version"] != manifest.Version {
		return false, errors.New("APPLICATION_TEMPLATE_INSTANCE_NOT_READY")
	}
	if routeRevision(instance["config"]) != routeRevision(step["config"]) || routeRevision(objectStringSlice(instance["permissions"])) != routeRevision(objectStringSlice(step["permissions"])) || routeRevision(pluginBindings(instance["hostBindings"])) != routeRevision(pluginBindings(step["hostBindings"])) {
		return false, errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
	}
	if err := validatePluginHostBindings(state, manifest, pluginBindings(step["hostBindings"]), objectStringSlice(step["permissions"])); err != nil {
		return false, err
	}
	if instance["status"] == "running" {
		return true, pluginDependencies(state, stringValue(step["serverId"]), manifest)
	}
	return false, nil
}

// 在任何安装和发布动作前重新核对原确认范围，不将排队期间修改过的主机当作原目标。
func validateTemplateTargets(s domain.State, task domain.Task, plan domain.Object) error {
	stored := findTask(s.Tasks, task.ID)
	asset := findObject(s.ApplicationAssets, task.TargetID)
	if stored == nil || stored.Action != task.Action || stored.TargetKind != task.TargetKind || stored.TargetID != task.TargetID ||
		routeRevision(stored.Payload["plan"]) != routeRevision(plan) || asset == nil || asset["projectId"] != plan["projectId"] {
		return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
	}
	hosts := map[string]domain.Object{}
	for _, expected := range objectSlice(plan["servers"]) {
		server := findObject(s.Servers, stringValue(expected["id"]))
		metrics := serverRuntimeMetrics(server)
		if server == nil || !serverAvailableToProject(server, stringValue(plan["projectId"])) ||
			expected["clusterId"] != metrics["swarmClusterId"] || expected["nodeId"] != metrics["swarmNodeId"] ||
			expected["connectionRevision"] != inventoryConnection(server) {
			return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if metrics["ssh"] != true || metrics["docker"] != true {
			return errors.New("APPLICATION_TEMPLATE_SERVER_NOT_READY")
		}
		hosts[stringValue(expected["id"])] = metrics
	}
	// 复用已运行的提供者不会经过安装探测，必须在每个写入步骤前检查整个已确认环境。
	for _, step := range objectSlice(plan["plugins"]) {
		metrics := hosts[stringValue(step["serverId"])]
		if metrics == nil {
			return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		if step["role"] == "runtime" && !templateManagerAvailable(metrics) {
			return errors.New("PLUGIN_SWARM_MANAGER_REQUIRED")
		}
		manifest, err := pluginManifest(objectMapFromAny(step["packageSnapshot"]))
		if err != nil {
			return err
		}
		if err := templatePluginEnvironment(metrics, manifest); err != nil {
			return err
		}
	}
	return nil
}
