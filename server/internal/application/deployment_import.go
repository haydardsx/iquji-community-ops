package application

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func importDeployment(state *domain.State, server, report, item domain.Object, nodes map[string]string) string {
	appID, projID, revision := stringValue(item["applicationId"]), stringValue(item["projectId"]), stringValue(item["revision"])
	if item["conflict"] == true || stringValue(item["conflict"]) != "" || !discoveryID.MatchString(appID) || revision == "" {
		return "conflict"
	}
	if projID == "" {
		return "legacy"
	}
	if !discoveryID.MatchString(projID) || !validDiscoveryName(stringValue(item["projectName"])) || !validDiscoveryName(stringValue(item["applicationName"])) || len(objectSlice(item["services"])) == 0 {
		return "conflict"
	}
	cluster := stringValue(report["clusterId"])
	app := findObject(state.Applications, appID)
	cfg := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", appID)
	manager := nodes[stringValue(item["deploymentManagerServerId"])]
	if manager == "" {
		manager = stringValue(server["id"])
	}
	if app != nil {
		if loc := deployedLocation(app); loc != nil {
			if loc["deploymentClusterId"] != cluster {
				return "conflict"
			}
			if original := stringValue(loc["deploymentManagerServerId"]); original != "" && findObject(state.Servers, original) != nil {
				manager = original
			}
		}
		if app["projectId"] != projID {
			return "conflict"
		}
		if old := stringValue(app["discoveryRevision"]); old != "" && old != revision && (stringValue(app["discoveryConfigDigest"]) == "" || app["discoveryConfigDigest"] != discoveryConfigDigest(cfg)) {
			item["localRevision"] = old
			local, _ := deploymentConfigSnapshot(*state, cfg)
			item["differences"] = deploymentDifferences(local, objectMapFromAny(item["config"]))
			return "conflict"
		}
		if stringValue(app["discoveryRevision"]) == "" && cfg != nil {
			portable, _ := deploymentConfigSnapshot(*state, cfg)
			if deployedLocation(app)["deploymentClusterId"] != cluster || deploymentDigest(portable) != deploymentDigest(item["config"]) {
				return "conflict"
			}
			app["discoveryRevision"], app["discoveryConfigDigest"] = revision, discoveryConfigDigest(cfg)
		}
	}
	proj := findObject(state.Projects, projID)
	now := domain.Now()
	if proj == nil {
		proj = normalizeCreatedObject("projects", domain.Object{"id": projID, "name": item["projectName"], "createdAt": now, "updatedAt": now}, state)
		state.Projects = append(state.Projects, proj)
	}
	if app == nil {
		app = normalizeCreatedObject("applications", domain.Object{"id": appID, "projectId": projID, "name": item["applicationName"], "parentApplicationId": firstNonEmptyString(stringValue(item["parentApplicationId"]), appID), "deploymentName": firstNonEmptyString(stringValue(item["deploymentName"]), "default"), "createdAt": now, "updatedAt": now}, state)
		state.Applications = append(state.Applications, app)
	}
	// 单项接管只拆分当前部署，不能因其他历史部署尚未迁移而改写它们。
	selected := domain.State{Applications: []domain.Object{app}, ApplicationAssets: state.ApplicationAssets}
	domain.MigrateApplicationAssets(&selected)
	state.ApplicationAssets = selected.ApplicationAssets
	linkDiscoveryID(proj, "applicationIds", stringValue(app["parentApplicationId"]))
	// 主机配置引用不能生成项目与服务器的显式绑定。
	if app["discoveryRevision"] != revision || cfg == nil || (app["discoveryConfigDigest"] == discoveryConfigDigest(cfg) && len(objectStringSlice(app["discoveryMissingNodes"])) > 0) {
		config, missingNodes := localDeploymentConfig(item, appID, manager, nodes)
		if cfg == nil {
			state.ApplicationDeploymentConfigs = append(state.ApplicationDeploymentConfigs, config)
		} else {
			config["id"] = cfg["id"]
			for i, c := range state.ApplicationDeploymentConfigs {
				if c["applicationId"] == appID {
					state.ApplicationDeploymentConfigs[i] = config
					break
				}
			}
		}
		app["discoveryConfigDigest"] = discoveryConfigDigest(config)
		app["discoveryMissingNodes"] = missingNodes
		app["discoveryMissingBindings"] = objectStringSlice(item["missingBindings"])
		if _, supplied := config["sourceConfig"]; !supplied {
			linkDiscoveryID(app, "discoveryMissingBindings", "sourceConfig")
		}
		app["discoveryRevision"] = revision
		app["deploymentLocation"] = domain.Object{"runtimeKind": item["runtimeKind"], "deploymentManagerServerId": manager, "deploymentClusterId": cluster}
		updateApplicationSourceKind(app, config)
	}
	item["missingNodes"] = app["discoveryMissingNodes"]
	item["missingBindings"] = app["discoveryMissingBindings"]
	if observed := objectMapFromAny(item["deploymentGenerations"]); len(observed) > 0 {
		local := objectMapFromAny(app["deploymentGenerations"])
		if len(objectMapFromAny(local["pending"])) == 0 {
			recovered := cloneDeploymentDeclaration(observed)
			for _, kind := range []string{"current", "previous"} {
				for _, service := range objectSlice(objectMapFromAny(recovered[kind])["services"]) {
					if id := nodes[stringValue(service["serverId"])]; id != "" {
						service["serverId"] = id
					}
				}
			}
			app["deploymentGenerations"] = recovered
		}
	}
	return "managed"
}

func deploymentDifferences(local, remote domain.Object) []string {
	fields := []string{}
	for _, key := range []string{"sourceConfig", "sourceKind", "runtimeKind", "deploymentManagerServerId", "buildServerId", "services", "containerConfig", "swarmRuntime", "releaseStrategy", "readiness", "coexistenceConfirmed", "environmentVariables", "outputVariables", "deliveryConfig"} {
		if deploymentDigest(local[key]) != deploymentDigest(remote[key]) {
			fields = append(fields, key)
		}
	}
	return fields
}

func linkDiscoveryID(item domain.Object, key, id string) {
	ids := objectStringSlice(item[key])
	if id != "" && !slices.Contains(ids, id) {
		item[key] = append(ids, id)
	}
}

// 此摘要只比较本机可编辑的配置，时间戳不影响草稿冲突判断。
func discoveryConfigDigest(config domain.Object) string {
	copy := cloneObject(config)
	for _, key := range []string{"updatedAt", "createdAt", "id", "discoveryRevision"} {
		delete(copy, key)
	}
	return deploymentDigest(copy)
}

func deploymentDigest(value any) string {
	raw, _ := json.Marshal(value)
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func localDeploymentConfig(item domain.Object, appID, manager string, nodes map[string]string) (domain.Object, []string) {
	// 保留盘点中的远端引用，下次连接其他成员时可重新映射。
	cfg := domain.CloneObjectWithoutUserReferences(objectMapFromAny(item["config"]))
	normalizeMissingApplicationSource(cfg)
	missing := []string{}
	remap := func(obj domain.Object, key string) {
		original := stringValue(obj[key])
		if original == "" {
			return
		}
		if id := nodes[original]; id != "" {
			obj[key] = id
		} else {
			delete(obj, key)
			if !slices.Contains(missing, original) {
				missing = append(missing, original)
			}
		}
	}
	remap(cfg, "buildServerId")
	cfg["deploymentManagerServerId"] = manager
	for _, service := range objectSlice(cfg["services"]) {
		remap(service, "serverId")
	}
	cfg["id"], cfg["applicationId"], cfg["updatedAt"] = domain.NewID("depconf"), appID, domain.Now()
	return cfg, missing
}
