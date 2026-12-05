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
		if !objectOnlyContainsKeys(item, "pluginId", "version", "role", "config", "permissions") || !plugins.ValidID(id) || !templatePluginVersion.MatchString(version) || !slices.Contains([]string{"runtime", "gateway", "build"}, role) || seen[id+":"+role] {
			return errors.New("APPLICATION_TEMPLATE_PLUGINS_INVALID")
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
		if slices.Contains([]string{"secretRef", "hostBindings", "serverId", "instanceId", "materialRef"}, key) {
			return true
		}
		if containsTemplateBinding(child) {
			return true
		}
	}
	for _, child := range objectSlice(value) {
		if containsTemplateBinding(domain.Object(child)) {
			return true
		}
	}
	return false
}
