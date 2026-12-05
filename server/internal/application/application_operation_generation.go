package application

import (
	"errors"
	"sort"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 启停只操作已确认的当前代；候选切流未决或旧代仍有连接时不能绕过恢复和清理。
func applicationOperationGenerationGuard(app domain.Object) error {
	generations := objectMapFromAny(app["deploymentGenerations"])
	if pending := objectMapFromAny(generations["pending"]); len(pending) > 0 {
		if pending["phase"] == "switching" {
			return errors.New("APPLICATION_GENERATION_RECOVERY_REQUIRED")
		}
		return errors.New("APPLICATION_GENERATION_PENDING")
	}
	if len(objectMapFromAny(generations["previous"])) > 0 {
		return errors.New("APPLICATION_GENERATION_CLEANUP_REQUIRED")
	}
	return nil
}

// 仅固定操作目标，不让探测时间、日志和健康状态变化使排队任务失效。
func applicationOperationTargetRevision(app, config domain.Object) string {
	services := []domain.Object{}
	swarm := objectMapFromAny(config["swarmRuntime"])
	for _, service := range objectSlice(swarm["services"]) {
		services = append(services, domain.Object{
			"slotKey": stringValue(service["slotKey"]), "serviceName": stringValue(service["serviceName"]),
			"serverId": stringValue(service["serverId"]), "replicas": numberValue(service["replicas"]),
		})
	}
	sort.Slice(services, func(i, j int) bool { return routeRevision(services[i]) < routeRevision(services[j]) })
	current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
	return routeRevision(domain.Object{
		"generationId": stringValue(current["id"]), "services": services,
		"deploymentManagerServerId": stringValue(config["deploymentManagerServerId"]),
		"deploymentClusterId":       stringValue(config["deploymentClusterId"]),
		"overlayNetwork":            firstNonEmptyString(stringValue(swarm["overlayNetwork"]), "iquops-public"),
	})
}

func validateApplicationOperationTarget(state domain.State, task domain.Task) error {
	app := findObject(state.Applications, task.TargetID)
	if app == nil {
		return errors.New("APPLICATION_NOT_FOUND")
	}
	if err := applicationOperationGenerationGuard(app); err != nil {
		return err
	}
	config := activeGenerationConfig(app, runtimeLocationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", task.TargetID)))
	expected := stringValue(task.Payload["runtimeTargetRevision"])
	if expected == "" {
		// 旧队列没有代际指纹，只能在尚未启用代际且原服务映射一致时继续执行。
		if len(objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])) > 0 {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		expected = applicationOperationTargetRevision(app, objectMapFromAny(task.Payload["runtimeConfigSnapshot"]))
	}
	if applicationOperationTargetRevision(app, config) != expected || applicationOperationTargetRevision(app, objectMapFromAny(task.Payload["runtimeConfigSnapshot"])) != expected {
		return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
	}
	return nil
}
