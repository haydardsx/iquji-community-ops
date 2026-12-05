package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 只重试从未完成安装的失败实例；升级、停用或其它生命周期失败不得走安装路径。
func failedPluginInstallation(state domain.State, instance domain.Object) *domain.Task {
	if instance == nil || instance["status"] != "failed" || stringValue(instance["installedAt"]) != "" {
		return nil
	}
	if failedID := stringValue(instance["failedInstallOperationId"]); failedID != "" && instance["installationOperationId"] == failedID {
		return &domain.Task{ID: failedID}
	}
	var failed *domain.Task
	for _, task := range state.Tasks {
		if task.TargetID != instance["serverId"] || task.Payload["instanceId"] != instance["id"] {
			continue
		}
		if task.Status == "succeeded" && slices.Contains([]string{"install_plugin", "configure_plugin", "start_plugin", "upgrade_plugin"}, task.Action) {
			return nil
		}
		if task.Action == "install_plugin" && task.Status == "failed" && pluginInstallationMatches(instance, task) {
			copy := task
			failed = &copy
		}
	}
	return failed
}

func pluginInstallationMatches(instance domain.Object, task domain.Task) bool {
	manifest := objectMapFromAny(objectMapFromAny(task.Payload["packageSnapshot"])["manifest"])
	return instance["id"] == task.Payload["instanceId"] && instance["serverId"] == task.TargetID &&
		instance["pluginId"] == manifest["id"] && instance["packageId"] == task.Payload["packageId"]
}

func samePluginInstallConfiguration(left, right any) bool {
	a, errA := json.Marshal(objectMapFromAny(left))
	b, errB := json.Marshal(objectMapFromAny(right))
	return errA == nil && errB == nil && bytes.Equal(a, b)
}

// 安装重试沿用原配置与资源授权，不能借重试变更版本或扩大权限。
func preparePluginInstallRetry(state domain.State, instance domain.Object, requested PluginOperationInput, input *PluginOperationInput, task *domain.Task) error {
	failed := failedPluginInstallation(state, instance)
	if failed == nil {
		return errors.New("PLUGIN_INSTANCE_ALREADY_EXISTS")
	}
	permissions := objectStringSlice(instance["permissions"])
	bindings := pluginBindings(instance["hostBindings"])
	if requested.Config != nil && !samePluginInstallConfiguration(requested.Config, instance["config"]) ||
		requested.Permissions != nil && !slices.Equal(requested.Permissions, permissions) ||
		requested.HostBindings != nil && !slices.Equal(requested.HostBindings, bindings) {
		return errors.New("PLUGIN_INSTALL_RETRY_CONFIG_CHANGED")
	}
	input.Config = cloneObject(objectMapFromAny(instance["config"]))
	input.Permissions, input.HostBindings = permissions, bindings
	task.Payload["config"], task.Payload["permissions"], task.Payload["hostBindings"] = input.Config, permissions, bindings
	task.Payload["retryInstallOperationId"] = failed.ID
	return nil
}

func (r *Runtime) markPluginInstallationFailed(ctx context.Context, task domain.Task, failure error) {
	_ = r.Store.MutateState(context.WithoutCancel(ctx), func(state *domain.State) error {
		instance := findObject(state.PluginInstances, stringValue(task.Payload["instanceId"]))
		if pluginInstallationMatches(instance, task) && (instance["installationOperationId"] == task.ID || instance["installationOperationId"] == nil && instance["status"] == "installing") {
			instance["status"], instance["lastErrorCode"] = "failed", failure.Error()
			instance["installationOperationId"], instance["failedInstallOperationId"] = task.ID, task.ID
			instance["updatedAt"] = domain.Now()
		}
		return nil
	})
}

func validatePluginInstallExecution(state domain.State, instance domain.Object, task domain.Task) error {
	if !pluginInstallationMatches(instance, task) {
		return errors.New("PLUGIN_PACKAGE_MISMATCH")
	}
	if instance["installationOperationId"] == task.ID && instance["status"] == "installing" {
		return nil
	}
	// 兼容旧 Worker 已保存意图、尚未完成的同一安装任务。
	if instance["installationOperationId"] == nil && instance["status"] == "installing" && task.Payload["retryInstallOperationId"] == nil {
		for _, saved := range state.Tasks {
			if saved.ID == task.ID && saved.Action == "install_plugin" && pluginInstallationMatches(instance, saved) {
				return nil
			}
		}
	}
	failed := failedPluginInstallation(state, instance)
	if failed == nil || task.Payload["retryInstallOperationId"] != failed.ID {
		return errors.New("PLUGIN_INSTANCE_ALREADY_EXISTS")
	}
	if !samePluginInstallConfiguration(task.Payload["config"], instance["config"]) ||
		!slices.Equal(objectStringSlice(task.Payload["permissions"]), objectStringSlice(instance["permissions"])) ||
		!slices.Equal(pluginBindings(task.Payload["hostBindings"]), pluginBindings(instance["hostBindings"])) {
		return errors.New("PLUGIN_INSTALL_RETRY_CONFIG_CHANGED")
	}
	return nil
}
