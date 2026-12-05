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
