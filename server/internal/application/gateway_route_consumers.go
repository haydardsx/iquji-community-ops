package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// 来源由实际业务引用核对，远端声明的名称或前缀不能自行指定本地导航目标。
func publicGatewayHealthForState(status gateway.Status, state domain.State, serverID string) domain.Object {
	result := publicGatewayHealth(status)
	routes := result["routes"].(map[string]domain.Object)
	for key, route := range status.Routes {
		if consumer := gatewayRouteConsumer(state, serverID, route); consumer != nil {
			routes[key]["consumer"] = consumer
		}
	}
	return result
}

func gatewayRouteConsumer(state domain.State, gatewayID string, route gateway.RouteSpec) domain.Object {
	consumer := func(plugin, kind, id, name, server string) domain.Object {
		return domain.Object{"pluginId": plugin, "kind": kind, "resourceId": id, "resourceName": name, "serverId": server}
	}
	for _, server := range state.Servers {
		id := stringValue(server["id"])
		if route.ApplicationID != "jenkins:"+id {
			continue
		}
		for _, binding := range domain.JenkinsAccessSnapshots(server) {
			bindingID := stringValue(binding["bindingId"])
			if bindingID != "" && binding["gatewayServerId"] == gatewayID && route.ID == "jenkins-"+bindingID && route.Revision == routeRevision(bindingID) {
				return consumer("iquops-deploy", "jenkins-access", id, stringValue(server["name"]), id)
			}
		}
	}
	for _, run := range state.FrpTunnelRuns {
		if route.ApplicationID != "frp:"+run.ID || domain.FrpGatewayServerID(run.ServerID, run.GatewayServerID, run.Mappings) != gatewayID {
			continue
		}
		kind := ""
		if route.ID == run.ID+":control" {
			kind = "tunnel-control"
		}
		for _, mapping := range run.Mappings {
			if mapping.PublicDomain != "" && route.ID == run.ID+":mapping:"+mapping.Name {
				kind = "tunnel-mapping"
			}
		}
		if kind != "" {
			for _, tunnel := range state.FrpTunnels {
				if tunnel.ID == run.TunnelID {
					return consumer("iquops-frps", kind, tunnel.ID, tunnel.Name, run.ServerID)
				}
			}
		}
	}
	for _, local := range state.Routes {
		if local["id"] != route.ID || local["applicationId"] != route.ApplicationID {
			continue
		}
		for _, snapshot := range append(possibleRouteSnapshots(local), local) {
			if snapshot["gatewayServerId"] == gatewayID {
				return consumer("iquops-tinyslb", "application-route", route.ID, stringValue(local["name"]), gatewayID)
			}
		}
	}
	for _, asset := range state.Domains {
		id := stringValue(asset["id"])
		if route.ID != "redirect-"+id || route.ApplicationID != "domain:"+route.ID {
			continue
		}
		snapshots := append(possibleRouteSnapshots(objectMapFromAny(asset["redirectRuntime"])), objectMapFromAny(asset["redirect"]))
		for _, snapshot := range snapshots {
			if snapshot["gatewayServerId"] == gatewayID {
				return consumer("iquops-tinyslb", "domain-redirect", id, stringValue(asset["name"]), gatewayID)
			}
		}
	}
	return nil
}
