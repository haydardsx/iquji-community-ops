package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 先汇总全部显式声明，递归依赖才能使用正确配置，不由列表顺序决定授权。
func templatePluginDeclarations(template domain.Object, input TemplateInstallInput) ([]domain.Object, map[string]domain.Object, error) {
	declarations := map[string]domain.Object{}
	order := []string{}
	gitBuild := objectMapFromAny(objectMapFromAny(template["config"])["sourceConfig"])["provider"] == "git"
	if gitBuild && input.Roles["build"] == "" {
		return nil, nil, errors.New("BUILD_SERVER_NOT_FOUND")
	}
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
		if id == "iquops-deploy" && (item["role"] == "build" || gitBuild && server == input.Roles["build"]) {
			if value := stringValue(config["role"]); value != "" && value != "build" {
				return nil, nil, errors.New("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED")
			}
			config["role"], item["requiresBuild"] = "build", true
		}
		item["config"], item["permissions"] = config, objectStringSlice(item["permissions"])
		key := id + ":" + server
		if old := declarations[key]; old != nil {
			if old["version"] != item["version"] {
				return nil, nil, errors.New("PLUGIN_DEPENDENCY_VERSION_MISMATCH")
			}
			if routeRevision(old["config"]) != routeRevision(config) || routeRevision(old["permissions"]) != routeRevision(item["permissions"]) {
				return nil, nil, errors.New("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT")
			}
			continue
		}
		declarations[key] = item
		order = append(order, key)
	}
	// 自动编排能力只补缺省声明，构建与运行在同一节点时共享构建角色。
	for _, role := range []string{"runtime", "build"} {
		if role == "build" && !gitBuild {
			continue
		}
		server := input.Roles[role]
		if server == "" {
			return nil, nil, errors.New("APPLICATION_TEMPLATE_ROLE_REQUIRED")
		}
		key := "iquops-deploy:" + server
		item := declarations[key]
		if item == nil {
			item = domain.Object{"pluginId": "iquops-deploy", "version": "1.0.0", "serverId": server, "role": role, "config": domain.Object{}, "permissions": []string{}}
			declarations[key] = item
			order = append(order, key)
		} else if item["version"] != "1.0.0" {
			return nil, nil, errors.New("PLUGIN_DEPENDENCY_VERSION_MISMATCH")
		}
		if role == "build" {
			config := objectMapFromAny(item["config"])
			if value := stringValue(config["role"]); value != "" && value != "build" {
				return nil, nil, errors.New("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED")
			}
			config["role"], item["requiresBuild"] = "build", true
		}
	}
	requested := make([]domain.Object, 0, len(order))
	for _, key := range order {
		requested = append(requested, declarations[key])
	}
	return requested, declarations, nil
}
