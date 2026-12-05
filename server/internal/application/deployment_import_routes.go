package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"slices"
	"strings"
)

func importDeploymentRoute(state *domain.State, app, observed domain.Object, cluster string, nodes map[string]string, server domain.Object, localResolver string) bool {
	marker := stringValue(observed["remoteRouteMarker"])
	if len(marker) != 24 || strings.Trim(marker, "0123456789abcdef") != "" {
		return false
	}
	routeID := stringValue(observed["routeId"])
	if routeID == "" {
		routeID = "route_recovered_" + marker
	}
	if !discoveryID.MatchString(routeID) {
		return false
	}
	gateway := nodes[stringValue(observed["gatewayServerId"])]
	if gateway == "" && (observed["gatewayServerId"] == nil || observed["gatewayServerId"] == "") {
		gateway = stringValue(server["id"])
	}
	if gateway == "" {
		return false
	}
	existing := findObject(state.Routes, routeID)
	if existing != nil && (existing["applicationId"] != app["id"] || (existing["remoteRouteMarker"] != nil && existing["remoteRouteMarker"] != marker)) {
		return false
	}
	domains := []domain.Object{}
	for _, seen := range objectSlice(observed["domains"]) {
		name := strings.ToLower(stringValue(seen["name"]))
		if !validDomainName(name) {
			return false
		}
		id := stringValue(seen["id"])
		if id == "" {
			id = "domain_recovered_" + routeRevision(name)
		}
		if !discoveryID.MatchString(id) {
			return false
		}
		asset := findObject(state.Domains, id)
		if asset != nil && !strings.EqualFold(name, stringValue(asset["name"])) {
			return false
		}
		if asset == nil {
			asset = findObjectBy(state.Domains, "name", name)
		}
		if asset == nil {
			asset = domain.Object{"id": id, "name": name, "createdAt": domain.Now(), "updatedAt": domain.Now()}
			state.Domains = append(state.Domains, asset)
		}
		if seen["tls"] == true {
			importDeploymentCertificate(state, asset, seen, gateway, localResolver)
			importInventoryUpgrade(asset, seen, observed, gateway, cluster, findObject(state.Servers, gateway))
		}
		entry := boundRouteDomain(asset)
		entry["tls"] = seen["tls"] == true
		domains = append(domains, entry)
	}
	if len(domains) == 0 || len(objectSlice(observed["rules"])) == 0 {
		return false
	}
	if existing != nil && (existing["status"] == "pending" || existing["pendingRemote"] != nil) {
		return true
	}
	rules, services := objectSlice(observed["rules"]), objectSlice(observed["services"])
	physical := make([]domain.Object, 0, len(services))
	for _, service := range services {
		copy := cloneObject(service)
		if name := stringValue(copy["physicalServiceName"]); name != "" {
			copy["logicalServiceName"], copy["serviceName"] = copy["serviceName"], name
			delete(copy, "physicalServiceName")
		}
		physical = append(physical, copy)
	}
	snap := domain.Object{"gatewayServerId": gateway, "revision": observed["revision"], "domains": domains, "services": physical, "rules": rules, "clusterId": cluster}
	for _, key := range []string{"network", "httpPort", "httpsPort", "provider", "generation"} {
		if v, ok := observed[key]; ok {
			snap[key] = v
		}
	}
	urls := appliedRouteURLs(RouteRuntimeInput{Domains: domains, Rules: rules, HTTPPort: int(numberValue(snap["httpPort"])), HTTPSPort: int(numberValue(snap["httpsPort"]))})
	snap["accessibleUrls"] = urls
	next := domain.Object{"id": routeID, "applicationId": app["id"], "projectId": app["projectId"], "status": "active", "remoteRouteMarker": marker, "domains": domains, "services": services, "rules": rules, "lastApplied": snap, "accessibleUrls": urls, "disabled": false}
	if existing == nil {
		next["createdAt"] = domain.Now()
	}
	upsertStateObjectByKey(&state.Routes, "id", routeID, next)
	return true
}

func discoveryBindingsAfterSave(app, config, changes domain.Object) {
	missing := objectStringSlice(app["discoveryMissingBindings"])
	var stillMissing []string
	for _, field := range missing {
		// 盘点中的空占位不代表用户确认过材料；只解除本次显式补全的字段。
		_, supplied := changes[strings.SplitN(field, ".", 2)[0]]
		if !supplied || !discoveryBindingProvided(config, field) {
			stillMissing = append(stillMissing, field)
		}
	}
	app["discoveryMissingBindings"] = stillMissing
	if len(objectStringSlice(app["discoveryMissingNodes"])) > 0 && stringValue(config["deploymentManagerServerId"]) != "" {
		services := objectSlice(objectMapFromAny(config["swarmRuntime"])["services"])
		if len(services) > 0 && !slices.ContainsFunc(services, func(s domain.Object) bool { return stringValue(s["serverId"]) == "" }) {
			delete(app, "discoveryMissingNodes")
		}
	}
}

func discoveryBindingProvided(cfg domain.Object, field string) bool {
	if field == "environmentVariables" {
		_, exists := cfg[field]
		return exists
	}
	if field == "sourceConfig" {
		_, err := validateApplicationSourceConfig(objectMapFromAny(cfg["sourceConfig"]))
		return err == nil
	}
	parts := strings.Split(field, ".")
	if len(parts) == 2 && (parts[0] == "environmentVariables" || parts[0] == "outputVariables") {
		variable := findObjectBy(objectSlice(cfg[parts[0]]), "key", parts[1])
		switch stringValue(variable["valueSource"]) {
		case "secret_ref":
			return stringValue(variable["secretRef"]) != ""
		case "output_ref":
			return stringValue(variable["outputId"]) != "" && stringValue(variable["outputApplicationId"]) != ""
		default:
			return stringValue(variable["plainValue"]) != ""
		}
	}
	var value any = cfg
	for _, part := range parts {
		switch list := value.(type) {
		case []domain.Object:
			value = findObjectBy(list, "key", part)
		case []any:
			value = findObjectBy(objectSlice(list), "key", part)
		default:
			value = objectMapFromAny(value)[part]
		}
	}
	switch v := value.(type) {
	case string:
		return v != ""
	case []any:
		return len(v) > 0
	case []string:
		return len(v) > 0
	case domain.Object:
		return len(v) > 0
	case map[string]any:
		return len(v) > 0
	}
	return false
}
