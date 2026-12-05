package application

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 发布计划保存入口声明，后续草稿编辑不会悄悄改变已批准发布。
func captureGenerationRouteDeclarations(state domain.State, plan domain.Object) {
	generation := objectMapFromAny(plan["generation"])
	routes, assets := []domain.Object{}, []domain.Object{}
	seen := map[string]bool{}
	for _, route := range state.Routes {
		if route["applicationId"] != plan["applicationId"] || len(objectMapFromAny(route["lastApplied"])) == 0 {
			continue
		}
		routes = append(routes, cloneGatewayDeclaration(route))
		for _, bound := range objectSlice(route["domains"]) {
			id := stringValue(bound["id"])
			if !seen[id] {
				assets = append(assets, cloneGatewayDeclaration(findObject(state.Domains, id)))
				seen[id] = true
			}
		}
	}
	generation["routeDeclarations"], generation["routeDomainAssets"] = routes, assets
}

func generationRouteState(state domain.State, plan domain.Object) (domain.State, error) {
	generation := objectMapFromAny(plan["generation"])
	routes := objectSlice(generation["routeDeclarations"])
	if len(routes) == 0 {
		return state, errors.New("APPLICATION_GENERATION_ROUTE_SNAPSHOT_REQUIRED")
	}
	active := 0
	for _, route := range state.Routes {
		if route["applicationId"] == plan["applicationId"] && len(objectMapFromAny(route["lastApplied"])) > 0 {
			active++
		}
	}
	if active != len(routes) {
		return state, errors.New("APPLICATION_GENERATION_ROUTE_CHANGED")
	}
	result := state
	result.Routes = append([]domain.Object{}, state.Routes...)
	result.Domains = append([]domain.Object{}, state.Domains...)
	for _, route := range routes {
		current := findObject(state.Routes, stringValue(route["id"]))
		if current == nil || current["applicationId"] != plan["applicationId"] || len(objectMapFromAny(current["pendingRemote"])) > 0 || objectMapFromAny(current["lastApplied"])["revision"] != objectMapFromAny(route["lastApplied"])["revision"] {
			return state, errors.New("APPLICATION_GENERATION_ROUTE_CHANGED")
		}
		for i, value := range result.Routes {
			if value["id"] == route["id"] {
				result.Routes[i] = cloneGatewayDeclaration(route)
			}
		}
	}
	for _, asset := range objectSlice(generation["routeDomainAssets"]) {
		for i, current := range result.Domains {
			if current["id"] == asset["id"] {
				result.Domains[i] = cloneGatewayDeclaration(asset)
			}
		}
	}
	return result, nil
}

func rememberMaintenanceGeneration(app, plan domain.Object) {
	if len(objectMapFromAny(plan["generation"])) > 0 {
		return
	}
	generations := objectMapFromAny(app["deploymentGenerations"])
	if len(objectMapFromAny(generations["current"])) == 0 {
		return
	}
	services := objectSlice(objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["swarmRuntime"])["services"])
	if len(services) == 0 {
		return
	}
	generations["current"] = domain.Object{"id": plan["id"], "phase": "active", "services": services, "activatedAt": domain.Now(), "releaseStrategy": "maintenance"}
}

func (r *Runtime) verifyCurrentGeneration(ctx context.Context, state domain.State, plan domain.Object) error {
	server := findObject(state.Servers, stringValue(plan["gatewayServerId"]))
	secret, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, server, secret)
	if err != nil {
		return errors.New("ROUTE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		return err
	}
	releaseGateway, err := lockGatewayMutation(ctx, client)
	if err != nil {
		return err
	}
	defer releaseGateway()
	status, err := provider.Status(ctx)
	if err != nil {
		return err
	}
	count := 0
	for _, route := range state.Routes {
		if route["applicationId"] != plan["applicationId"] || len(objectMapFromAny(route["lastApplied"])) == 0 {
			continue
		}
		remote, exists := providerRoute(status, stringValue(plan["applicationId"]), stringValue(route["id"]))
		if !exists || remote.Revision != stringValue(objectMapFromAny(route["lastApplied"])["revision"]) {
			return errors.New("GATEWAY_REVISION_CONFLICT")
		}
		if _, err := provider.SyncRoute(ctx, remote); err != nil {
			return err
		}
		count++
	}
	if count == 0 {
		return errors.New("APPLICATION_ACTIVE_ROUTE_REQUIRED")
	}
	return nil
}

func cloneGatewayDeclaration(value domain.Object) domain.Object {
	raw, _ := json.Marshal(value)
	var result domain.Object
	_ = json.Unmarshal(raw, &result)
	return result
}
