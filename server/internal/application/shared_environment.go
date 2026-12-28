package application

import (
	"context"
	"errors"
	"slices"
	"sort"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// ServerSharedEnvironment 只投影已探测事实和业务引用，不把发现既有环境等同于接管。
func (r *Runtime) ServerSharedEnvironment(ctx context.Context, serverID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	server := findObject(state.Servers, serverID)
	if server == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	metrics := serverRuntimeMetrics(server)
	members := []domain.Object{}
	clusterID := stringValue(metrics["swarmClusterId"])
	for _, candidate := range state.Servers {
		id := stringValue(candidate["id"])
		facts := serverRuntimeMetrics(candidate)
		if id == serverID || clusterID != "" && facts["swarmClusterId"] == clusterID {
			members = append(members, domain.Object{"serverId": id, "name": firstNonEmptyString(stringValue(candidate["name"]), id), "role": firstNonEmptyString(stringValue(facts["swarmRole"]), "unknown")})
		}
	}
	sort.Slice(members, func(i, j int) bool { return stringValue(members[i]["serverId"]) < stringValue(members[j]["serverId"]) })
	resources := []domain.Object{}
	for _, component := range []string{"docker", "swarm"} {
		ids := []string{serverID}
		resourceMembers := []domain.Object{}
		name, capability, scope := "Docker Engine", "container.runtime", "server"
		resourceID := "server:" + serverID + ":docker"
		if component == "swarm" {
			name, capability, scope = "Docker Swarm", "container.orchestration", "cluster"
			resourceMembers = members
			if clusterID != "" {
				resourceID = "cluster:" + clusterID + ":swarm"
			} else {
				resourceID = "server:" + serverID + ":swarm"
			}
			ids = []string{}
			for _, member := range members {
				ids = append(ids, stringValue(member["serverId"]))
			}
		}
		users := sharedEnvironmentUsers(state, ids, component)
		reasons := []string{"SHARED_ENVIRONMENT_EXPLICIT_MAINTENANCE_REQUIRED"}
		if len(users) > 0 {
			reasons = append(reasons, "SHARED_ENVIRONMENT_IN_USE")
		}
		ownership := "observed"
		if objectMapFromAny(objectMapFromAny(server["sharedEnvironment"])[component])["managed"] == true {
			ownership = "managed"
		}
		if ownership == "observed" {
			reasons = append(reasons, "SHARED_ENVIRONMENT_EXTERNAL_USAGE_UNVERIFIED")
		}
		resource := domain.Object{"id": resourceID, "name": name, "capability": capability, "manager": "host", "scope": scope, "status": sharedEnvironmentStatus(metrics, component), "version": stringValue(metrics["dockerVersion"]), "ownership": ownership, "members": resourceMembers, "users": users,
			"maintenance": domain.Object{"canRemove": false, "reasonCodes": reasons, "affectedServerIds": ids}}
		if source := environmentInstallationSource(server, component); source != nil {
			resource["installationSource"] = source
		}
		if component == "swarm" {
			resource["clusterId"], resource["role"] = clusterID, firstNonEmptyString(stringValue(metrics["swarmRole"]), "unknown")
		}
		resources = append(resources, resource)
	}
	return domain.Object{"serverId": serverID, "checkedAt": stringValue(objectMapFromAny(server["health"])["checkedAt"]), "resources": resources}, nil
}

func sharedEnvironmentStatus(metrics domain.Object, component string) string {
	if metrics["ssh"] == false {
		return "unavailable"
	}
	if metrics[component] == true {
		if component == "swarm" && metrics["swarmVerificationStatus"] != "verified" {
			return "unknown"
		}
		return "ready"
	}
	if metrics[component+"Status"] == "missing" || component == "swarm" && metrics["swarmVerificationStatus"] == "not_joined" {
		return "missing"
	}
	if _, present := metrics[component]; present {
		return "unavailable"
	}
	return "unknown"
}

// 使用关系来自实例绑定和业务声明；停用实例和保留代际仍占有资源。
func sharedEnvironmentUsers(state domain.State, serverIDs []string, component string) []domain.Object {
	users, seen := []domain.Object{}, map[string]bool{}
	add := func(user domain.Object) {
		key := stringValue(user["kind"]) + ":" + stringValue(user["id"]) + ":" + stringValue(user["serverId"]) + ":" + stringValue(user["resourceId"])
		if !seen[key] {
			users, seen[key] = append(users, user), true
		}
	}
	for _, instance := range state.PluginInstances {
		id := stringValue(instance["serverId"])
		if !slices.Contains(serverIDs, id) {
			continue
		}
		manifest := instanceEnvironmentManifest(state, instance)
		if !manifestUsesEnvironment(instance, manifest, component) {
			continue
		}
		name := firstNonEmptyString(manifest.Name, stringValue(instance["pluginId"]))
		add(domain.Object{"kind": "plugin", "id": instance["id"], "name": name, "pluginId": instance["pluginId"], "instanceId": instance["id"], "serverId": id, "resourceId": pluginServiceName(instance)})
	}
	for _, serverID := range serverIDs {
		for _, reason := range calculateServerReferenceImpact(state, serverID).Reasons {
			// 关联只描述 DNS 解析目标，只有转发和跳转规则会使用网关容器。
			if reason["code"] == "SERVER_REFERENCED_BY_DOMAIN" {
				continue
			}
			if component == "swarm" {
				switch reason["code"] {
				case "SERVER_REFERENCED_BY_TUNNEL", "SERVER_HAS_ACTIVE_TUNNEL_RUN", "SERVER_REFERENCED_BY_ROUTE_GATEWAY":
					continue
				}
				if reason["field"] == "buildServerId" {
					continue
				}
			}
			kind, id := stringValue(reason["resourceKind"]), stringValue(reason["resourceId"])
			name, reference := stringValue(reason["resourceName"]), id
			switch kind {
			case "applicationDeploymentConfig":
				cfg := findObject(state.ApplicationDeploymentConfigs, id)
				if cfg == nil {
					cfg = findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", id)
				}
				id = stringValue(cfg["applicationId"])
				name, kind = stringValue(findObject(state.Applications, id)["name"]), "application"
			case "applicationInstance":
				id, name, kind = stringValue(reason["applicationId"]), stringValue(reason["applicationName"]), "application"
			case "releasePlan":
				plan := findObject(state.ReleasePlans, id)
				id = stringValue(plan["applicationId"])
				name, kind = stringValue(findObject(state.Applications, id)["name"]), "application"
			case "frpTunnel":
				if tunnel := domain.FindFrpTunnel(state.FrpTunnels, id); tunnel != nil {
					name = tunnel.Name
				}
				kind = "tunnel"
			case "frpTunnelRun":
				if run := domain.FindFrpTunnelRun(state.FrpTunnelRuns, id); run != nil {
					id = run.TunnelID
					if tunnel := domain.FindFrpTunnel(state.FrpTunnels, id); tunnel != nil {
						name = tunnel.Name
					}
				}
				kind = "tunnel"
			case "gateway_route", "domain", "jenkinsAccess":
				name, kind = firstNonEmptyString(name, id), "gateway"
			default:
				continue
			}
			if id != "" {
				add(domain.Object{"kind": kind, "id": id, "name": firstNonEmptyString(name, id), "serverId": serverID, "resourceId": reference})
			}
		}
	}
	addPersistedEnvironmentUsers(state, serverIDs, component, add)
	sort.Slice(users, func(i, j int) bool { return deploymentDigest(users[i]) < deploymentDigest(users[j]) })
	return users
}

// 探测缓存与计划都可能先于现场清理。只投影服务器和代际标识，不复制配置或路由内容。
func addPersistedEnvironmentUsers(state domain.State, serverIDs []string, component string, add func(domain.Object)) {
	plans := make(map[string]domain.Object, len(state.ReleasePlans))
	for _, plan := range state.ReleasePlans {
		if id := stringValue(plan["id"]); id != "" {
			plans[id] = plan
		}
	}
	for _, app := range state.Applications {
		id := stringValue(app["id"])
		if id == "" {
			continue
		}
		name := firstNonEmptyString(stringValue(app["name"]), id)
		record := func(serverID, reference string) {
			if serverID != "" && slices.Contains(serverIDs, serverID) {
				add(domain.Object{"kind": "application", "id": id, "name": name, "serverId": serverID, "resourceId": firstNonEmptyString(reference, id)})
			}
		}
		collect := func(snapshot domain.Object, reference string) {
			record(stringValue(snapshot["deploymentManagerServerId"]), reference)
			for _, service := range objectSlice(snapshot["services"]) {
				record(stringValue(service["serverId"]), reference)
			}
		}
		for _, snapshot := range []domain.Object{objectMapFromAny(app["deploymentLocation"]), objectMapFromAny(app["runtimeSnapshot"])} {
			config := objectMapFromAny(snapshot["config"])
			if component == "swarm" && firstNonEmptyString(stringValue(snapshot["runtimeKind"]), stringValue(config["runtimeKind"])) == runtimeKindDocker {
				continue
			}
			reference := firstNonEmptyString(stringValue(snapshot["releasePlanId"]), stringValue(config["releasePlanId"]))
			collect(snapshot, reference)
			collect(config, reference)
		}
		generations := objectMapFromAny(app["deploymentGenerations"])
		for _, field := range []string{"current", "previous", "pending"} {
			generation := objectMapFromAny(generations[field])
			reference := stringValue(generation["id"])
			plan := plans[reference]
			if component == "swarm" && plan != nil && configuredRuntimeKind(plan) == runtimeKindDocker {
				continue
			}
			collect(generation, reference)
			if plan == nil {
				continue
			}
			collect(plan, reference)
			collect(objectMapFromAny(plan["buildSnapshot"]), reference)
			if component == "docker" {
				record(releasePlanBuildServerID(plan), reference)
			}
		}
	}
}
