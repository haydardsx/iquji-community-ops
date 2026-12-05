package application

import "github.com/haydardsx/iquji-community-ops/server/internal/domain"

// 只接管已经通过节点身份、服务标签和协议握手核验的实例，绝不重装远端网关。
func importDiscoveredGatewayInstances(state *domain.State, report domain.Object, nodes map[string]string) {
	for _, metadata := range objectSlice(report["gatewayInstances"]) {
		serverID := nodes[stringValue(metadata["serverId"])]
		server := findObject(state.Servers, serverID)
		id := stringValue(metadata["id"])
		if server == nil || !applicationResourceName.MatchString(id) || metadata["pluginId"] != "iquops-tinyslb" || metadata["socket"] != pluginRemoteRoot(domain.Object{"id": id})+"/rpc/plugin.sock" {
			metadata["importState"] = "conflict"
			continue
		}
		conflict := false
		for _, instance := range state.PluginInstances {
			if instance["id"] == id && (instance["serverId"] != serverID || instance["pluginId"] != "iquops-tinyslb") || instance["serverId"] == serverID && instance["pluginId"] == "iquops-tinyslb" && instance["id"] != id {
				conflict = true
			}
		}
		if socket := tinySLBSocket(server); socket != "" && socket != metadata["socket"] {
			conflict = true
		}
		if conflict {
			metadata["importState"] = "conflict"
			continue
		}
		instance := findObject(state.PluginInstances, id)
		if instance == nil {
			instance = domain.Object{"id": id, "serverId": serverID, "pluginId": "iquops-tinyslb", "createdAt": domain.Now(), "config": domain.Object{"driver": "traefik"}, "permissions": []string{"status-read"}}
			state.PluginInstances = append(state.PluginInstances, instance)
		}
		instance["packageId"], instance["version"] = metadata["packageId"], metadata["version"]
		instance["status"], instance["checkedAt"], instance["adopted"] = "running", domain.Now(), true
		instance["serviceId"], instance["serviceName"] = metadata["serviceId"], metadata["serviceName"]
		server["tinyslbSocket"] = metadata["socket"]
		metadata["importState"] = "managed"
	}
}
