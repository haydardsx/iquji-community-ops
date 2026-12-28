package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"slices"
	"strings"
)

func discoveryBindingsAfterSave(app, config, changes domain.Object) {
	missing := objectStringSlice(app["discoveryMissingBindings"])
	var stillMissing []string
	for _, field := range missing {
		// 盘点中的空占位不代表用户确认过材料；只解除本次显式补全的字段。
		_, supplied := changes[strings.SplitN(field, ".", 2)[0]]
		if !supplied || !discoveryBindingProvided(config, field) {
			stillMissing = append(stillMissing, field)
		}
	}
	app["discoveryMissingBindings"] = stillMissing
	if len(objectStringSlice(app["discoveryMissingNodes"])) > 0 && stringValue(config["deploymentManagerServerId"]) != "" {
		services := objectSlice(config["services"])
		if len(services) > 0 && !slices.ContainsFunc(services, func(s domain.Object) bool { return stringValue(s["serverId"]) == "" }) {
			delete(app, "discoveryMissingNodes")
		}
	}
}

func discoveryBindingProvided(cfg domain.Object, field string) bool {
	if field == "environmentVariables" {
		_, exists := cfg[field]
		return exists
	}
	if field == "sourceConfig" {
		_, err := validateApplicationSourceConfig(objectMapFromAny(cfg["sourceConfig"]))
		return err == nil
	}
	parts := strings.Split(field, ".")
	if len(parts) == 2 && (parts[0] == "environmentVariables" || parts[0] == "outputVariables") {
		variable := findObjectBy(objectSlice(cfg[parts[0]]), "key", parts[1])
		switch stringValue(variable["valueSource"]) {
		case "secret_ref":
			return stringValue(variable["secretRef"]) != ""
		case "output_ref":
			return stringValue(variable["outputId"]) != "" && stringValue(variable["outputApplicationId"]) != ""
		default:
			return stringValue(variable["plainValue"]) != ""
		}
	}
	var value any = cfg
	for _, part := range parts {
		switch list := value.(type) {
		case []domain.Object:
			value = findObjectBy(list, "key", part)
		case []any:
			value = findObjectBy(objectSlice(list), "key", part)
		default:
			value = objectMapFromAny(value)[part]
		}
	}
	switch v := value.(type) {
	case string:
		return v != ""
	case []any:
		return len(v) > 0
	case []string:
		return len(v) > 0
	case domain.Object:
		return len(v) > 0
	case map[string]any:
		return len(v) > 0
	}
	return false
}
