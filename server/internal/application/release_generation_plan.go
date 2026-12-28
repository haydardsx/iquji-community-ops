package application

import (
	"encoding/json"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func rememberMaintenanceGeneration(app, plan domain.Object) {
	if len(objectMapFromAny(plan["generation"])) > 0 {
		return
	}
	generations := objectMapFromAny(app["deploymentGenerations"])
	services := objectSlice(deploymentRuntime(objectMapFromAny(plan["buildSnapshot"]))["services"])
	if len(services) == 0 {
		return
	}
	app["deploymentGenerations"] = generations
	generations["current"] = domain.Object{"id": plan["id"], "phase": "active", "services": services, "activatedAt": domain.Now(), "releaseStrategy": "maintenance"}
}

func cloneDeploymentDeclaration(value domain.Object) domain.Object {
	raw, _ := json.Marshal(value)
	var result domain.Object
	_ = json.Unmarshal(raw, &result)
	return result
}

// 代际记录保存实际服务。还原任务配置时按槽位取回该代的副本数，不读取修改后的草稿数量。
func setGenerationServices(config domain.Object, services []domain.Object) {
	config["services"] = domain.CloneObjectSlice(services)
	replicas := domain.Object{}
	for _, service := range objectSlice(config["services"]) {
		replicas[stringValue(service["slotKey"])] = firstNonNil(service["replicas"], 1)
		delete(service, "replicas")
	}
	if configuredRuntimeKind(config) == runtimeKindSwarm {
		swarm := cloneObject(objectMapFromAny(config["swarmRuntime"]))
		swarm["replicas"] = replicas
		config["swarmRuntime"] = swarm
	}
}
