package application

import (
	"context"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func readInventoryGateway(ctx context.Context, client *ssh.Client) (gateway.Status, bool, error) {
	status, metadata, err := discoverInventoryGateway(ctx, client)
	return status, metadata != nil, err
}

func discoverInventoryGateway(ctx context.Context, client *ssh.Client) (gateway.Status, domain.Object, error) {
	if err := remoteRun(ctx, client, "test -d /opt/iquops/plugins"); err != nil {
		return gateway.Status{}, nil, nil
	}
	command := `docker service ls --filter label=iquops.owner=iquops --filter label=iquops.plugin-id=iquops-tinyslb --format '{{.ID}}'`
	ids, err := remoteOutput(ctx, client, command)
	if err != nil {
		return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_UNAVAILABLE")
	}
	if strings.TrimSpace(ids) == "" {
		return gateway.Status{}, nil, nil
	}
	list := strings.Fields(ids)
	var local []domain.Object
	for _, serviceID := range list {
		service, err := routeInspectService(ctx, client, serviceID)
		if err != nil {
			return gateway.Status{}, nil, err
		}
		labels := objectMapFromAny(objectMapFromAny(service["Spec"])["Labels"])
		id := stringValue(labels["iquops.plugin-instance"])
		if !applicationResourceName.MatchString(id) {
			return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_INVALID")
		}
		if objectMapFromAny(service["Spec"])["Name"] != pluginServiceName(domain.Object{"id": id}) {
			continue
		}
		socket := pluginRemoteRoot(domain.Object{"id": id}) + "/rpc/plugin.sock"
		if remoteRun(ctx, client, "test -S "+shellQuote(socket)) == nil {
			local = append(local, service)
		}
	}
	if len(local) == 0 {
		return gateway.Status{}, nil, nil
	}
	if len(local) != 1 {
		return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_CONFLICT")
	}
	service := local[0]
	labels := objectMapFromAny(objectMapFromAny(service["Spec"])["Labels"])
	id := stringValue(labels["iquops.plugin-instance"])
	if !applicationResourceName.MatchString(id) {
		return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_INVALID")
	}
	socket := pluginRemoteRoot(domain.Object{"id": id}) + "/rpc/plugin.sock"
	p, err := remoteGatewayProvider(client, domain.Object{"tinyslbSocket": socket})
	if err != nil {
		return gateway.Status{}, nil, err
	}
	instance := domain.Object{"id": id}
	manifest, err := pluginManifest(pluginPackage(domain.EmptyState(), "iquops-tinyslb@1.0.0"))
	if err != nil || stringValue(objectMapFromAny(service["Spec"])["Name"]) != pluginServiceName(instance) {
		return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_INVALID")
	}
	in := PluginExecutionInput{Instance: instance, Manifest: manifest, OperationID: "discovery"}
	value, err := pluginRPC(ctx, client, in, "plugin.handshake", domain.Object{"protocolVersion": 1})
	if err != nil || value["id"] != manifest.ID || value["version"] != manifest.Version || numberValue(value["protocolVersion"]) != 1 {
		return gateway.Status{}, nil, errors.New("GATEWAY_DISCOVERY_INVALID")
	}
	metadata := domain.Object{"id": id, "pluginId": manifest.ID, "version": manifest.Version, "packageId": manifest.ID + "@" + manifest.Version, "socket": socket, "serviceId": service["ID"], "serviceName": objectMapFromAny(service["Spec"])["Name"]}
	status, err := p.Status(ctx)
	return status, metadata, err
}
func groupGatewayDeployments(rows, nodes []domain.Object, manager string, status gateway.Status) []domain.Object {
	active := map[string]map[string]bool{}
	for _, route := range status.Routes {
		for _, source := range route.Sources {
			if source.Component != "" {
				continue
			}
			if active[route.ApplicationID] == nil {
				active[route.ApplicationID] = map[string]bool{}
			}
			active[route.ApplicationID][source.ServiceID] = true
		}
	}
	manifests := map[string]map[string]bool{}
	for _, row := range rows {
		app := stringValue(row["applicationId"])
		if active[app][stringValue(row["serviceId"])] && stringValue(row["manifest"]) != "" {
			if manifests[app] == nil {
				manifests[app] = map[string]bool{}
			}
			manifests[app][stringValue(row["manifest"])] = true
		}
	}
	selected, retained := []domain.Object{}, map[string][]domain.Object{}
	for _, row := range rows {
		app := stringValue(row["applicationId"])
		if ids := active[app]; len(ids) > 0 && !ids[stringValue(row["serviceId"])] && !manifests[app][stringValue(row["manifest"])] {
			retained[app] = append(retained[app], row)
		} else {
			selected = append(selected, row)
		}
	}
	apps := groupDeployments(selected, nodes, manager)
	for _, app := range apps {
		id := stringValue(app["applicationId"])
		if len(active[id]) == 0 {
			continue
		}
		seen := map[string]bool{}
		for _, service := range objectSlice(app["services"]) {
			seen[stringValue(service["serviceId"])] = true
		}
		for service := range active[id] {
			if !seen[service] {
				app["conflict"] = "GATEWAY_SERVICE_NOT_DISCOVERED"
			}
		}
		for _, route := range status.Routes {
			if route.ApplicationID != id {
				continue
			}
			for _, source := range route.Sources {
				service := findObjectBy(objectSlice(app["services"]), "serviceId", source.ServiceID)
				if service != nil && source.LogicalServiceName != "" {
					service["logicalServiceName"] = source.LogicalServiceName
				}
			}
		}
		generationID := ""
		for _, route := range status.Routes {
			if route.ApplicationID != id {
				continue
			}
			for _, source := range route.Sources {
				if source.Generation != "" && generationID != "" && source.Generation != generationID {
					app["conflict"] = "GATEWAY_GENERATION_CONFLICT"
				}
				if source.Generation != "" {
					generationID = source.Generation
				}
			}
		}
		if observed := observedGenerationID(objectSlice(app["services"])); observed != "adopted" {
			generationID = observed
		}
		if generationID == "" {
			generationID = "adopted"
		}
		for _, service := range objectSlice(app["services"]) {
			configured := findObjectBy(objectSlice(objectMapFromAny(objectMapFromAny(app["config"])["swarmRuntime"])["services"]), "slotKey", stringValue(service["slotKey"]))
			if configured != nil && stringValue(service["logicalServiceName"]) != "" {
				configured["serviceName"] = service["logicalServiceName"]
			}
		}
		generations := domain.Object{"current": domain.Object{"id": generationID, "routeRevision": status.Applications[id].Revision, "phase": "active", "services": app["services"]}}
		old := groupDeployments(retained[id], nodes, manager)
		if len(old) > 0 {
			generations["previous"] = domain.Object{"id": observedGenerationID(objectSlice(old[0]["services"])), "phase": "retained", "services": old[0]["services"], "cleanupRequired": true, "summary": "已停止接收新请求；清理可能中断尚未结束的连接"}
		}
		app["deploymentGenerations"] = generations
	}
	return apps
}
func appendGatewayInventoryRoutes(apps []domain.Object, status gateway.Status, server string) map[string]bool {
	markers := map[string]bool{}
	for _, route := range status.Routes {
		app := findObjectBy(apps, "applicationId", route.ApplicationID)
		if app == nil || route.Redirect != nil {
			continue
		}
		domains, rules, bindings := []domain.Object{}, []domain.Object{}, []domain.Object{}
		for _, d := range route.Domains {
			domains = append(domains, domain.Object{"id": d.ID, "name": d.Name, "tls": d.TLS})
		}
		for _, r := range route.Rules {
			rules = append(rules, domain.Object{"path": r.Path, "pathHandling": r.PathHandling, "rewriteTargetPath": r.RewriteTargetPath})
		}
		for _, source := range route.Sources {
			service := findObjectBy(objectSlice(app["services"]), "serviceId", source.ServiceID)
			if service == nil {
				app["conflict"] = "GATEWAY_SERVICE_NOT_DISCOVERED"
				continue
			}
			logical := firstNonEmptyString(source.LogicalServiceName, stringValue(service["logicalServiceName"]), stringValue(service["serviceName"]))
			bindings = append(bindings, domain.Object{"slotKey": source.SlotKey, "serviceName": logical, "physicalServiceName": service["serviceName"], "portName": source.PortName, "weight": source.Weight})
		}
		mark := route.Marker
		if mark == "" {
			mark = routeRevision(route.ID)
		}
		markers[mark] = true
		app["routes"] = append(objectSlice(app["routes"]), domain.Object{"routeId": route.ID, "remoteRouteMarker": mark, "revision": route.Revision, "gatewayServerId": server, "domains": domains, "rules": rules, "services": bindings, "provider": "single_node", "generation": status.Applications[route.ApplicationID].Revision})
	}
	return markers
}

func observedGenerationID(services []domain.Object) string {
	id := ""
	for _, service := range services {
		current := stringValue(service["releasePlanId"])
		if current == "" || id != "" && current != id {
			return "adopted"
		}
		id = current
	}
	if id == "" {
		return "adopted"
	}
	return id
}
