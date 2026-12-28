package application

import (
	"context"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type pluginTargetCheckKey struct{}

// WithPluginTargetCheck 让调用方在解析实际绑定之后、返回预览或入队之前复核精确目标。
// 只传资产身份和动作所在服务器，不向调用方暴露实例配置或秘密材料。
func WithPluginTargetCheck(ctx context.Context, check func([]string, string) error) context.Context {
	return context.WithValue(ctx, pluginTargetCheckKey{}, check)
}

func checkPluginTargets(ctx context.Context, targets []string, invocationServer string) error {
	if check, ok := ctx.Value(pluginTargetCheckKey{}).(func([]string, string) error); ok {
		return check(targets, invocationServer)
	}
	return nil
}

func bindingTargets(bindings []plugins.HostBinding) []string {
	var targets []string
	for _, binding := range bindings {
		if binding.AssetID != "" {
			targets = append(targets, binding.AssetKind+":"+binding.AssetID)
		}
	}
	return targets
}

func checkPluginOperationTargets(ctx context.Context, task *domain.Task, instance domain.Object, input PluginOperationInput) error {
	targets := bindingTargets(input.HostBindings)
	// 复用实例、失败重试和升级回退可能使用已保存的绑定。停止及卸载只撤销能力。
	if instance != nil && input.Action != "stop_plugin" && input.Action != "uninstall_plugin" {
		targets = append(targets, bindingTargets(pluginBindings(instance["hostBindings"]))...)
	}
	if len(targets) > 0 {
		task.Payload["assetTargets"] = uniqueStrings(targets)
	}
	return checkPluginTargets(ctx, targets, "")
}

func checkTemplateTargets(ctx context.Context, plan domain.Object, execute bool) error {
	for _, step := range objectSlice(plan["plugins"]) {
		server := ""
		if execute && stringValue(step["action"]) != "" {
			server = stringValue(step["serverId"])
		}
		if err := checkPluginTargets(ctx, bindingTargets(pluginBindings(step["hostBindings"])), server); err != nil {
			return err
		}
	}
	return nil
}
