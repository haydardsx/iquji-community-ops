package application

import (
	"errors"
	"regexp"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

var templatePluginVersion = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$`)

// 模板只保存插件声明和角色；实例身份及秘密在安装时绑定。
func validateTemplatePlugins(raw any) error {
	if raw == nil {
		return nil
	}
	if !applicationObjectArray(raw) {
		return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
	}
	seen := map[string]bool{}
	for _, item := range objectSlice(raw) {
		id, version, role := stringValue(item["pluginId"]), stringValue(item["version"]), stringValue(item["role"])
		if !objectOnlyContainsKeys(item, "pluginId", "version", "role", "config", "permissions", "action") || !plugins.ValidID(id) || !templatePluginVersion.MatchString(version) || !slices.Contains([]string{"runtime", "gateway", "build"}, role) || seen[id+":"+role] {
			return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
		}
		if action, ok := item["action"]; ok && (!plugins.ValidID(stringValue(action)) || role != "runtime") {
			return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
		}
		if config, ok := item["config"]; ok {
			switch config.(type) {
			case domain.Object, map[string]any:
			default:
				return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
			}
		}
		if permissions, ok := item["permissions"]; ok {
			switch values := permissions.(type) {
			case []string:
			case []any:
				if len(values) != len(objectStringSlice(permissions)) {
					return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
				}
			default:
				return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
			}
			grants := map[string]bool{}
			for _, grant := range objectStringSlice(permissions) {
				if !plugins.ValidID(grant) || grants[grant] {
					return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
				}
				grants[grant] = true
			}
		}
		seen[id+":"+role] = true
		if containsTemplateBinding(item) {
			return errors.New("APPLICATION_TEMPLATE_NOT_PORTABLE")
		}
	}
	return nil
}
func containsTemplateBinding(value any) bool {
	object := objectMapFromAny(value)
	for key, child := range object {
		if slices.Contains([]string{"secretRef", "hostBindings", "serverId", "instanceId", "materialRef", "assetId", "applicationId", "projectId"}, key) {
			return true
		}
		if containsTemplateBinding(child) {
			return true
		}
	}
	switch items := value.(type) {
	case []any:
		return slices.ContainsFunc(items, containsTemplateBinding)
	case []domain.Object, []map[string]any:
		return slices.ContainsFunc(objectSlice(value), func(child domain.Object) bool { return containsTemplateBinding(child) })
	}
	return false
}
