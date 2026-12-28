package application

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func validateProviderGrant(m plugins.Manifest, action string, permissions []string, bindings []plugins.HostBinding, id string) error {
	approved := false
	for _, a := range m.Actions {
		if a.ID == action && !a.ReadOnly && slices.Contains(permissions, a.Permission) {
			approved = true
		}
	}
	if !approved {
		return errors.New("PLUGIN_PERMISSION_REQUIRED")
	}
	for _, b := range bindings {
		if b.AssetKind != "application" || b.AssetID != id {
			continue
		}
		for _, h := range m.HostCapabilities {
			if h.Name == b.Name && h.Kind == "asset-read" && slices.Contains(permissions, h.Permission) {
				return nil
			}
		}
	}
	return errors.New("PLUGIN_HOST_BINDING_DENIED")
}

// 业务配置保留在提供者实例。只交付获授权的应用、幂等部署标识与名称。
func providerArguments(asset, id, name string) domain.Object {
	return domain.Object{"applicationId": asset, "deploymentId": id, "name": name}
}

func providerArgumentsWithSlots(asset, id, name string, slots map[string]string) domain.Object {
	arguments := providerArguments(asset, id, name)
	if len(slots) > 0 {
		arguments["slotAssignments"] = slots
	}
	return arguments
}

func slotAssignmentMap(value any) map[string]string {
	result := map[string]string{}
	switch typed := value.(type) {
	case map[string]string:
		for key, item := range typed {
			result[key] = item
		}
	case domain.Object:
		for key, item := range typed {
			if value := stringValue(item); value != "" {
				result[key] = value
			}
		}
	case map[string]any:
		for key, item := range typed {
			if value := stringValue(item); value != "" {
				result[key] = value
			}
		}
	}
	return result
}

func providerActionSupportsSlots(m plugins.Manifest, action string, arguments domain.Object) bool {
	for _, item := range m.Actions {
		if item.ID == action {
			var schema domain.Object
			if json.Unmarshal(item.InputSchema, &schema) != nil {
				return false
			}
			properties := objectMapFromAny(schema["properties"])
			if _, declared := properties["slotAssignments"]; !declared {
				return false
			}
			return plugins.ValidateValue(json.RawMessage(item.InputSchema), arguments) == nil
		}
	}
	return false
}

func (r *Runtime) executeTemplateProvider(ctx context.Context, task domain.Task, plan, step domain.Object) (string, error) {
	s, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	if err = validateTemplateTargets(s, task, plan); err != nil {
		return "", err
	}
	for _, item := range objectSlice(plan["plugins"]) {
		ready, err := validateTemplatePluginStep(s, item)
		if err != nil {
			return "", err
		}
		if !ready {
			return "", errors.New("APPLICATION_TEMPLATE_INSTANCE_NOT_READY")
		}
	}
	action := stringValue(step["action"])
	pkg := objectMapFromAny(step["packageSnapshot"])
	m, err := pluginManifest(pkg)
	if err != nil || action == "" || action != m.TemplateAction || step["role"] != "runtime" {
		return "", errors.New("PLUGIN_ACTION_UNDECLARED")
	}
	if err = validateProviderGrant(m, action, objectStringSlice(step["permissions"]), pluginBindings(step["hostBindings"]), task.TargetID); err != nil {
		return "", err
	}
	child := task
	child.Action, child.TargetKind, child.TargetID = "invoke_plugin_action", "server", stringValue(step["serverId"])
	child.Payload = cloneObject(step)
	child.Payload["packageId"] = stringValue(pkg["id"])
	child.Payload["expectedGrantRevision"] = pluginGrantRevision(findObject(s.PluginInstances, stringValue(step["instanceId"])))
	child.Payload["pluginAction"] = action
	child.Payload["arguments"] = providerArgumentsWithSlots(task.TargetID, stringValue(plan["deploymentId"]), stringValue(plan["name"]), slotAssignmentMap(plan["slotAssignments"]))
	if err = ctx.Err(); err != nil {
		return "", err
	}
	if _, err = r.executePluginTask(ctx, child); err != nil {
		return "模板提供者执行失败，请核对该部署标识后恢复", err
	}
	r.appendRuntimeMessage(task, "template", "provider", "info", "已执行模板声明的插件动作 "+m.ID+" / "+action)
	return "插件动作已完成，部署结果由提供者管理", nil
}
