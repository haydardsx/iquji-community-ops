package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func inventoryConnection(server domain.Object) string {
	return deploymentDigest(pickDeploymentFields(server, "id", "sshHostFingerprint", "publicHost", "privateHost", "port", "sshUser", "secretAssetIds", "connectionProxy"))
}

func inventoryInstance(s domain.State, id string, write bool) (string, error) {
	owner := legacyCapabilityOwner[legacyTaskCapability["adopt_server_deployment"]]
	for _, instance := range s.PluginInstances {
		if owner == "" || instance["serverId"] != id || instance["pluginId"] != owner || instance["status"] != "running" || pluginRequiresApproval(instance) {
			continue
		}
		pkg := pluginPackage(s, stringValue(instance["packageId"]))
		if pkg == nil || pkg["builtin"] != true || objectMapFromAny(pkg["manifest"])["id"] != instance["pluginId"] {
			continue
		}
		permissions := objectStringSlice(instance["permissions"])
		if write && !containsString(permissions, "deployment-adopt") {
			return "", errors.New("PLUGIN_PERMISSION_REQUIRED")
		}
		return deploymentDigest(pickDeploymentFields(instance, "id", "packageId", "version", "permissions", "config", "hostBindings", "updatedAt")), nil
	}
	return "", errors.New("DEPLOYMENT_PLUGIN_NOT_RUNNING")
}

func inventoryLocal(s domain.State, item domain.Object) string {
	id := stringValue(item["applicationId"])
	owner := firstNonEmptyString(stringValue(item["parentApplicationId"]), id)
	return deploymentDigest([]domain.Object{findObject(s.Projects, stringValue(item["projectId"])), findObject(s.ApplicationAssets, owner), findObject(s.Applications, id), findObjectBy(s.ApplicationDeploymentConfigs, "applicationId", id)})
}

// 只在副本上演算当前部署。禁止借用其他节点的连接或接管网关、证书及路由。
func previewDeploymentInventory(s domain.State, server, report domain.Object) {
	report["connection"] = inventoryConnection(server)
	report["instance"], _ = inventoryInstance(s, stringValue(server["id"]), false)
	report["previewId"] = domain.NewID("preview")
	for _, item := range objectSlice(report["applications"]) {
		id := stringValue(item["applicationId"])
		item["localDigest"] = inventoryLocal(s, item)
		item["importState"] = "conflict"
		if report["status"] != "complete" || stringValue(report["clusterId"]) == "" || stringValue(report["nodeId"]) == "" || !matchingOwner(s, item) {
			continue
		}
		draft := domain.State{Projects: domain.CloneObjectSliceWithoutUserReferences(s.Projects), ApplicationAssets: domain.CloneObjectSliceWithoutUserReferences(s.ApplicationAssets), Applications: domain.CloneObjectSliceWithoutUserReferences(s.Applications), ApplicationDeploymentConfigs: domain.CloneObjectSliceWithoutUserReferences(s.ApplicationDeploymentConfigs), Servers: domain.CloneObjectSliceWithoutUserReferences(s.Servers)}
		result := importSelected(&draft, server, report, item)
		if result == "managed" {
			result = "create"
			if app := findObject(s.Applications, id); app != nil {
				result = "update"
				if app["discoveryRevision"] == item["revision"] && len(objectStringSlice(app["discoveryMissingNodes"])) == 0 {
					result = "managed"
				}
			}
		}
		item["importState"] = result
	}
}

func matchingOwner(s domain.State, item domain.Object) bool {
	id, project := stringValue(item["applicationId"]), stringValue(item["projectId"])
	owner := firstNonEmptyString(stringValue(item["parentApplicationId"]), id)
	if project == "" {
		return findObject(s.Applications, id) == nil && findObject(s.ApplicationAssets, owner) == nil && findObjectBy(s.ApplicationDeploymentConfigs, "applicationId", id) == nil
	}
	if findObject(s.Applications, id) == nil && findObjectBy(s.ApplicationDeploymentConfigs, "applicationId", id) != nil {
		return false
	}
	if !discoveryID.MatchString(owner) {
		return false
	}
	if p := findObject(s.Projects, project); p != nil && p["name"] != item["projectName"] {
		return false
	}
	if a := findObject(s.ApplicationAssets, owner); a != nil && (a["projectId"] != project || a["name"] != item["applicationName"]) {
		return false
	}
	// 同一应用下的部署名称必须唯一。不能让远端元数据把另一个部署伪装成已有环境。
	name := firstNonEmptyString(stringValue(item["deploymentName"]), "default")
	for _, deployment := range s.Applications {
		if deployment["id"] == id {
			if deployment["parentApplicationId"] != owner {
				return false
			}
		} else if deployment["parentApplicationId"] == owner && deployment["deploymentName"] == name {
			return false
		}
	}
	return true
}

func importSelected(s *domain.State, server, report, item domain.Object) string {
	selected := domain.CloneObjectWithoutUserReferences(item)
	nodes := map[string]string{}
	if remote := stringValue(report["remoteServerId"]); remote != "" {
		nodes[remote] = stringValue(server["id"])
	}
	result := importDeployment(s, server, report, selected, nodes)
	if result == "legacy" {
		// 旧服务只记录运行事实，不包含可重建的来源与变量。确认前即可看到需补齐的内容。
		if _, err := legacyClaimVersions(objectSlice(selected["services"])); err != nil {
			item["conflict"] = err.Error()
			return "conflict"
		}
		selected["config"] = legacyDeploymentConfig(selected)
		_, selected["missingNodes"] = localDeploymentConfig(selected, stringValue(item["applicationId"]), stringValue(server["id"]), nodes)
		selected["missingBindings"] = []string{"sourceConfig", "environmentVariables"}
	}
	for _, k := range []string{"missingNodes", "missingBindings", "localRevision", "differences"} {
		if value, ok := selected[k]; ok {
			item[k] = value
		}
	}
	return result
}

func validateAdoption(s domain.State, id string, p domain.Object) (domain.Object, error) {
	instance, err := inventoryInstance(s, id, true)
	if err != nil {
		return nil, err
	}
	server := findObject(s.Servers, id)
	report := findObject(s.DeploymentDiscoveries, id)
	if stringValue(server["sshHostFingerprint"]) == "" || report["connection"] != inventoryConnection(server) {
		return nil, errors.New("SERVER_CONNECTION_CHANGED")
	}
	if report["status"] != "complete" || report["instance"] != instance || stringValue(p["previewId"]) == "" || report["previewId"] != p["previewId"] {
		return nil, errors.New("DEPLOYMENT_ADOPTION_UNAVAILABLE")
	}
	item := findObjectBy(objectSlice(report["applications"]), "applicationId", stringValue(p["applicationId"]))
	if item == nil || item["revision"] != p["revision"] || item["localDigest"] != inventoryLocal(s, item) || !containsString([]string{"legacy", "create", "update"}, stringValue(item["importState"])) {
		return nil, errors.New("DEPLOYMENT_REVISION_CONFLICT")
	}
	if item["importState"] != "legacy" && !inventoryNamesMatch(item, p) {
		return nil, errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	if owner, ok := p["parentApplicationId"]; ok && owner != firstNonEmptyString(stringValue(item["parentApplicationId"]), stringValue(item["applicationId"])) {
		return nil, errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	if digest, ok := p["projectDigest"]; ok && digest != deploymentDigest(findObject(s.Projects, stringValue(p["projectId"]))) {
		return nil, errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	target := item
	if item["importState"] == "legacy" {
		target = p
	}
	if !matchingOwner(s, target) {
		return nil, errors.New("DEPLOYMENT_PROJECT_CONFLICT")
	}
	return item, nil
}

func inventoryNamesMatch(item, p domain.Object) bool {
	return item["projectId"] == p["projectId"] && item["projectName"] == p["projectName"] && item["applicationName"] == p["applicationName"]
}
func verifySelectedInventory(s domain.State, id string, p, remote domain.Object) (domain.Object, error) {
	old, err := validateAdoption(s, id, p)
	if err != nil {
		return nil, err
	}
	report := findObject(s.DeploymentDiscoveries, id)
	item := findObjectBy(objectSlice(remote["applications"]), "applicationId", stringValue(p["applicationId"]))
	if remote["status"] != "complete" || report["clusterId"] != remote["clusterId"] || report["nodeId"] != remote["nodeId"] || report["remoteServerId"] != remote["remoteServerId"] || item == nil || item["conflict"] != nil {
		return nil, errors.New("DEPLOYMENT_ADOPTION_UNAVAILABLE")
	}
	if old["revision"] != item["revision"] || old["parentApplicationId"] != item["parentApplicationId"] || !inventoryNamesMatch(old, item) || deploymentDigest(old["services"]) != deploymentDigest(item["services"]) {
		return nil, errors.New("DEPLOYMENT_REVISION_CONFLICT")
	}
	return item, nil
}
func commitAdoption(s *domain.State, id string, p, remote domain.Object) error {
	old, err := validateAdoption(*s, id, p)
	if err != nil {
		return err
	}
	item := findObjectBy(objectSlice(remote["applications"]), "applicationId", stringValue(p["applicationId"]))
	report := findObject(s.DeploymentDiscoveries, id)
	if item == nil || item["conflict"] != nil {
		return errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
	}
	if old["importState"] != "legacy" {
		if _, err = verifySelectedInventory(*s, id, p, remote); err != nil {
			return err
		}
	} else if remote["status"] != "complete" || remote["nodeId"] != report["nodeId"] || remote["clusterId"] != report["clusterId"] || remote["remoteServerId"] != report["remoteServerId"] || item["revision"] == old["revision"] {
		return errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
	}
	owner := firstNonEmptyString(stringValue(item["parentApplicationId"]), stringValue(item["applicationId"]))
	if owner != firstNonEmptyString(stringValue(old["parentApplicationId"]), stringValue(old["applicationId"])) || !inventoryNamesMatch(item, p) || !matchingOwner(*s, item) || importSelected(s, findObject(s.Servers, id), remote, item) != "managed" {
		return errors.New("DEPLOYMENT_ADOPTION_UNVERIFIED")
	}
	old["importState"], old["revision"], old["claimedServiceVersions"] = "managed", item["revision"], item["claimedServiceVersions"]
	for _, k := range []string{"projectId", "projectName", "applicationName", "missingNodes", "missingBindings"} {
		old[k] = item[k]
	}
	return nil
}

// 只有首个服务的版本可以因归属标记发生变化。其余槽位及认领清单都必须与预览一致。
func verifiedClaim(before, after domain.Object, expected string) bool {
	if expected == "" || after["revision"] != expected || after["conflict"] != nil {
		return false
	}
	old, next := objectSlice(before["services"]), objectSlice(after["services"])
	versions := objectMapFromAny(after["claimedServiceVersions"])
	if len(old) == 0 || len(old) != len(next) || len(old) != len(versions) {
		return false
	}
	for i, service := range old {
		id := stringValue(service["serviceId"])
		version := numberValue(service["version"])
		if id == "" || version <= 0 || numberValue(versions[id]) != version {
			return false
		}
		candidate := cloneObject(next[i])
		current := numberValue(candidate["version"])
		if i == 0 && current <= version || i != 0 && current != version {
			return false
		}
		candidate["version"] = service["version"]
		if deploymentDigest(candidate) != deploymentDigest(service) {
			return false
		}
	}
	return true
}
