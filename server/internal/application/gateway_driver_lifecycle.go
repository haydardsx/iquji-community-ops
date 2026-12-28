package application

import (
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 旧组件接口不能绕过网关实例的整体生命周期与接管保护。
func gatewayDriverTaskGuard(task domain.Task) error {
	switch strings.ToLower(strings.TrimSpace(task.Action)) {
	case string(domain.TaskActionInstallTraefikGateway), string(domain.TaskActionUninstallTraefikGateway):
		return errors.New("GATEWAY_DRIVER_LIFECYCLE_REQUIRED")
	}
	return nil
}

// 探测缓存可能暂时为空；持久化运行位置和未清理代际仍保有集群依赖。
func swarmPersistedDeploymentReference(state domain.State, serverID string) bool {
	uses := func(snapshot domain.Object) bool {
		if snapshot["deploymentManagerServerId"] == serverID {
			return true
		}
		for _, service := range objectSlice(snapshot["services"]) {
			if service["serverId"] == serverID {
				return true
			}
		}
		return false
	}
	for _, app := range state.Applications {
		config := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(app["id"]))
		if configuredRuntimeKind(config) == runtimeKindDocker {
			continue
		}
		for _, snapshot := range []domain.Object{deployedLocation(app), objectMapFromAny(app["runtimeSnapshot"])} {
			config := objectMapFromAny(snapshot["config"])
			if snapshot["runtimeKind"] == runtimeKindDocker || config["runtimeKind"] == runtimeKindDocker || deployedLocation(app)["runtimeKind"] == runtimeKindDocker {
				continue
			}
			if uses(snapshot) || uses(config) {
				return true
			}
		}
		for _, field := range []string{"current", "previous", "pending"} {
			generation := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])[field])
			if uses(generation) {
				return true
			}
			if id := stringValue(generation["id"]); id != "" {
				plan := findObject(state.ReleasePlans, id)
				if uses(plan) || uses(objectMapFromAny(plan["buildSnapshot"])) {
					return true
				}
			}
		}
	}
	return false
}
