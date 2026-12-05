package application

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"slices"
)

// 远端稳定节点标识只通过已经信任并核验的节点映射到本机记录。
func deploymentNodeMap(state *domain.State, server, report domain.Object) map[string]string {
	nodes := map[string]string{}
	cluster := stringValue(report["clusterId"])
	for _, node := range objectSlice(report["nodes"]) {
		for _, local := range state.Servers {
			m := serverRuntimeMetrics(local)
			if stringValue(local["sshHostFingerprint"]) != "" && cluster != "" && m["swarmClusterId"] == cluster && m["swarmNodeId"] == node["nodeId"] && stringValue(node["nodeId"]) != "" {
				remote := stringValue(node["serverId"])
				if !deploymentID(remote) {
					continue
				}
				if m["swarmVerificationStatus"] != "verified" {
					continue
				}
				m["swarmRemoteServerId"] = remote
				nodes[remote] = stringValue(local["id"])
				break
			}
		}
	}
	if remote := stringValue(report["remoteServerId"]); remote != "" {
		nodes[remote] = stringValue(server["id"])
	}
	return nodes
}

func mergeDiscovery(state *domain.State, server, report domain.Object) {
	cluster := stringValue(report["clusterId"])
	if cluster == "" || stringValue(report["nodeId"]) == "" {
		return
	}
	health := objectMapFromAny(server["health"])
	metrics := objectMapFromAny(health["metrics"])
	if remote := stringValue(report["remoteServerId"]); remote != "" {
		metrics["swarmRemoteServerId"] = remote
	}
	metrics["swarmNodeId"], metrics["swarmClusterId"] = report["nodeId"], cluster
	if report["status"] == "complete" {
		metrics["swarm"], metrics["swarmControlAvailable"], metrics["swarmVerificationStatus"], metrics["swarmRole"] = true, true, "verified", "manager"
	}
	health["metrics"] = metrics
	server["health"] = health
	if report["status"] != "complete" {
		return
	}
	nodes := deploymentNodeMap(state, server, report)
	importDiscoveredGatewayInstances(state, report, nodes)
	report["certResolver"] = managedTraefikResolver(stringValue(report["certResolver"]))
	for _, item := range objectSlice(report["applications"]) {
		item["importState"] = importDeployment(state, server, report, item, nodes)
	}
}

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
	domain.MigrateApplicationAssets(state)
	linkDiscoveryID(proj, "applicationIds", stringValue(app["parentApplicationId"]))
	linkDiscoveryID(proj, "serverIds", manager)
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
		app["deploymentLocation"] = domain.Object{"deploymentManagerServerId": manager, "deploymentClusterId": cluster}
		updateApplicationSourceKind(app, config)
	}
	item["missingNodes"] = app["discoveryMissingNodes"]
	item["missingBindings"] = app["discoveryMissingBindings"]
	for _, route := range objectSlice(item["routes"]) {
		if !importDeploymentRoute(state, app, route, cluster, nodes, server, stringValue(report["certResolver"])) {
			return "conflict"
		}
	}
	if observed := objectMapFromAny(item["deploymentGenerations"]); len(observed) > 0 {
		local := objectMapFromAny(app["deploymentGenerations"])
		if len(objectMapFromAny(local["pending"])) == 0 {
			recovered := cloneGatewayDeclaration(observed)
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
	for _, key := range []string{"sourceConfig", "deploymentManagerServerId", "buildServerId", "gatewayServerId", "swarmRuntime", "placement", "environmentVariables", "outputVariables", "deliveryConfig"} {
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
	for _, key := range []string{"buildServerId", "gatewayServerId"} {
		remap(cfg, key)
	}
	cfg["deploymentManagerServerId"] = manager
	for _, service := range objectSlice(objectMapFromAny(cfg["swarmRuntime"])["services"]) {
		remap(service, "serverId")
	}
	placement := objectMapFromAny(cfg["placement"])
	if original := objectStringSlice(placement["eligibleServerIds"]); len(original) > 0 {
		ids := []string{}
		for _, old := range original {
			if id := nodes[old]; id != "" {
				ids = append(ids, id)
			} else if !slices.Contains(missing, old) {
				missing = append(missing, old)
			}
		}
		placement["eligibleServerIds"] = ids
	}
	cfg["id"], cfg["applicationId"], cfg["updatedAt"] = domain.NewID("depconf"), appID, domain.Now()
	return cfg, missing
}
