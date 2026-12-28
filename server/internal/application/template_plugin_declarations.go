package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 先汇总全部显式声明，递归依赖才能使用正确配置，不由列表顺序决定授权。
func templatePluginDeclarations(template domain.Object, input TemplateInstallInput) ([]domain.Object, map[string]domain.Object, error) {
	declarations := map[string]domain.Object{}
	order := []string{}
	for _, source := range objectSlice(template["plugins"]) {
		item := cloneObject(source)
		id, server := stringValue(item["pluginId"]), input.Roles[stringValue(item["role"])]
		if server == "" {
			return nil, nil, errors.New("APPLICATION_TEMPLATE_ROLE_REQUIRED")
		}
		item["serverId"] = server
		config := cloneObject(objectMapFromAny(item["config"]))
		if config == nil {
			config = domain.Object{}
		}
		item["requiresBuild"] = item["role"] == "build" && config["role"] == "build"
		item["config"], item["permissions"] = config, objectStringSlice(item["permissions"])
		key := id + ":" + server
		if old := declarations[key]; old != nil {
			if old["version"] != item["version"] {
				return nil, nil, errors.New("PLUGIN_DEPENDENCY_VERSION_MISMATCH")
			}
			// 空运行配置接受同一实例已声明的构建配置，显式的运行配置仍须完全一致。
			oldConfig := objectMapFromAny(old["config"])
			if old["role"] == "runtime" && len(oldConfig) == 0 && item["requiresBuild"] == true {
				old["config"] = config
			} else if item["role"] == "runtime" && len(config) == 0 && old["requiresBuild"] == true {
				config = oldConfig
			}
			if routeRevision(old["config"]) != routeRevision(config) || routeRevision(old["permissions"]) != routeRevision(item["permissions"]) {
				return nil, nil, errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
			}
			// 同一实例可承担多个角色。保留运行时动作和构建要求，避免声明顺序改变执行者。
			old["requiresBuild"] = old["requiresBuild"] == true || item["requiresBuild"] == true
			if item["role"] == "runtime" {
				old["role"] = item["role"]
				if item["action"] != nil {
					old["action"] = item["action"]
				}
			}
			continue
		}
		declarations[key] = item
		order = append(order, key)
	}
	requested := make([]domain.Object, 0, len(order))
	for _, key := range order {
		requested = append(requested, declarations[key])
	}
	return requested, declarations, nil
}
