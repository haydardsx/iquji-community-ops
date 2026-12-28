package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func serviceServerIDs(config domain.Object) []string {
	ids := []string{}
	seen := map[string]bool{}
	for _, service := range objectSlice(config["services"]) {
		if id := stringValue(service["serverId"]); id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	return ids
}

// 发布和运行任务按槽位合并参数。持久化配置、清单和构建快照始终分别保存公共策略、容器和编排参数。
func deploymentRuntime(config domain.Object) domain.Object {
	runtime := cloneObject(objectMapFromAny(config["containerConfig"]))
	swarm := objectMapFromAny(config["swarmRuntime"])
	for key, value := range pickDeploymentFields(swarm, "overlayNetwork", "updateConfig", "rollbackConfig") {
		runtime[key] = value
	}
	for key, value := range pickDeploymentFields(config, "releaseStrategy", "readiness", "coexistenceConfirmed") {
		runtime[key] = value
	}
	replicas := objectMapFromAny(swarm["replicas"])
	services := domain.CloneObjectSlice(objectSlice(config["services"]))
	for _, service := range services {
		service["replicas"] = firstNonNil(replicas[stringValue(service["slotKey"])], 1)
	}
	runtime["services"] = services
	return runtime
}

// 更新服务时只清除失效的节点和副本引用，显式提交的无效值仍交给校验拒绝。
func reconcileDeploymentSelection(existing, config, input domain.Object) {
	_, changeServices := input["services"]
	_, changeManager := input["deploymentManagerServerId"]
	_, changeSwarm := input["swarmRuntime"]
	changeKind := configuredRuntimeKind(config) != configuredRuntimeKind(existing)
	if changeKind && !changeSwarm {
		delete(config, "swarmRuntime")
	}
	ids := serviceServerIDs(config)
	// 只切换方案时保留服务和引用。原来分布在多台服务器的服务由用户重新指定单机目标。
	if changeKind && configuredRuntimeKind(config) == runtimeKindDocker && !changeServices && len(ids) > 1 {
		services := domain.CloneObjectSlice(objectSlice(config["services"]))
		for _, service := range services {
			service["serverId"] = ""
		}
		config["services"] = services
		ids = nil
	}
	if !changeManager && (changeKind || !containsString(ids, stringValue(config["deploymentManagerServerId"]))) {
		config["deploymentManagerServerId"] = ""
	}
	if configuredRuntimeKind(config) == runtimeKindDocker && !changeManager {
		config["deploymentManagerServerId"] = firstString(ids)
	}
	if changeServices && !changeSwarm && config["swarmRuntime"] != nil {
		swarm := cloneObject(objectMapFromAny(config["swarmRuntime"]))
		replicas := objectMapFromAny(swarm["replicas"])
		retained := domain.Object{}
		for _, service := range objectSlice(config["services"]) {
			slot := stringValue(service["slotKey"])
			if value, ok := replicas[slot]; ok {
				retained[slot] = value
			}
		}
		swarm["replicas"] = retained
		config["swarmRuntime"] = swarm
	}
}

func normalizeDeploymentRuntimeConfig(state domain.State, projectID string, config domain.Object) error {
	if config["readiness"] == nil {
		delete(config, "readiness")
	}
	container := objectMapFromAny(config["containerConfig"])
	swarm := objectMapFromAny(config["swarmRuntime"])
	if !objectOnlyContainsKeys(container, "ports", "volumes", "command", "shellEntrypoint", "initializeCommand", "healthCommand", "logCommand") {
		return errors.New("APPLICATION_CONTAINER_CONFIG_INVALID")
	}
	if !objectOnlyContainsKeys(swarm, "overlayNetwork", "replicas", "updateConfig", "rollbackConfig") {
		return errors.New("APPLICATION_SWARM_CONFIG_INVALID")
	}
	if value := stringValue(swarm["overlayNetwork"]); value != "" && !applicationResourceName.MatchString(value) {
		return errors.New("APPLICATION_SWARM_NAME_INVALID")
	}
	slots, names := map[string]bool{}, map[string]bool{}
	if value, exists := config["services"]; exists && !applicationObjectArray(value) {
		return errors.New("APPLICATION_SERVICE_CONFIG_INVALID")
	}
	for _, service := range objectSlice(config["services"]) {
		if !objectOnlyContainsKeys(service, "slotKey", "serviceName", "serverId") {
			return errors.New("APPLICATION_SERVICE_CONFIG_INVALID")
		}
		slot, name := stringValue(service["slotKey"]), stringValue(service["serviceName"])
		if !applicationResourceName.MatchString(slot) || !applicationResourceName.MatchString(name) || slots[slot] || names[name] {
			return errors.New("APPLICATION_SERVICE_NAME_INVALID")
		}
		slots[slot], names[name] = true, true
		if id := stringValue(service["serverId"]); id != "" {
			server := findObject(state.Servers, id)
			if server == nil || !serverAvailableToProject(server, projectID) {
				return errors.New("APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT")
			}
		}
	}
	ids := serviceServerIDs(config)
	manager := stringValue(config["deploymentManagerServerId"])
	if configuredRuntimeKind(config) == runtimeKindDocker {
		if len(ids) > 1 || manager != "" && manager != firstString(ids) {
			return errors.New("APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED")
		}
		if len(swarm) != 0 {
			return errors.New("APPLICATION_SWARM_CONFIG_INVALID")
		}
		config["deploymentManagerServerId"] = firstString(ids)
		delete(config, "swarmRuntime")
	} else if manager != "" && !containsString(ids, manager) {
		return errors.New("DEPLOYMENT_MANAGER_NOT_IN_SERVICES")
	}
	if value, exists := swarm["replicas"]; exists {
		switch value.(type) {
		case domain.Object, map[string]any:
		default:
			return errors.New("APPLICATION_REPLICAS_INVALID")
		}
		for slot, count := range objectMapFromAny(value) {
			if !slots[slot] || !integerInRange(count, 1, 2147483647) {
				return errors.New("APPLICATION_REPLICAS_INVALID")
			}
		}
	}
	if update := objectMapFromAny(swarm["updateConfig"]); len(update) > 0 {
		if !objectOnlyContainsKeys(update, "parallelism", "order", "failureAction") || stringValue(update["order"]) != "start-first" {
			return errors.New("APPLICATION_UPDATE_STRATEGY_INVALID")
		}
	}
	return validateContainerRuntime(deploymentRuntime(config))
}
