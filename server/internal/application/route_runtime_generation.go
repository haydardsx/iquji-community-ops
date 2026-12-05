package application

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// 同一发布的全部入口在远端同一批次切流；失败时 Tiny SLB 恢复并核验原配置。
func (r *Runtime) syncGenerationRoutes(ctx context.Context, state domain.State, plan domain.Object, services []domain.Object, task domain.Task) (map[string]domain.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	appID := stringValue(plan["applicationId"])
	server := findObject(state.Servers, stringValue(plan["gatewayServerId"]))
	if server == nil || tinySLBSocket(server) == "" {
		return nil, errors.New("APPLICATION_TINYSLB_REQUIRED")
	}
	secret, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, server, secret)
	if err != nil {
		return nil, errors.New("ROUTE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		return nil, err
	}
	releaseGateway, err := lockGatewayMutation(ctx, client)
	if err != nil {
		return nil, err
	}
	defer releaseGateway()
	current, err := provider.Status(ctx)
	if err != nil {
		return nil, err
	}
	saved := findObject(state.ReleasePlans, stringValue(plan["id"]))
	if frozen := objectMapFromAny(objectMapFromAny(saved["generation"])["routeBatch"]); len(frozen) > 0 {
		return r.resumeGenerationRoutes(ctx, state, plan, client, provider, current, frozen)
	}
	state, err = generationRouteState(state, plan)
	if err != nil {
		return nil, err
	}
	for _, route := range objectSlice(objectMapFromAny(plan["generation"])["routeDeclarations"]) {
		if remote, exists := providerRoute(current, appID, stringValue(route["id"])); exists && remote.Revision != stringValue(objectMapFromAny(route["lastApplied"])["revision"]) {
			return nil, errors.New("GATEWAY_REVISION_CONFLICT")
		}
	}
	batch := gateway.RouteBatch{ApplicationID: appID, Revision: stringValue(plan["id"]), ExpectedRevision: current.Applications[appID].Revision}
	config := cloneObject(findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", appID))
	if config == nil {
		return nil, errors.New("APPLICATION_DEPLOYMENT_CONFIG_REQUIRED")
	}
	snapshot := objectMapFromAny(plan["buildSnapshot"])
	swarm := objectMapFromAny(snapshot["swarmRuntime"])
	config["gatewayServerId"] = server["id"]
	logical := []domain.Object{}
	for _, svc := range services {
		copy := cloneObject(svc)
		if name := stringValue(svc["logicalServiceName"]); name != "" {
			copy["serviceName"] = name
		}
		logical = append(logical, copy)
	}
	logicalRuntime := cloneObject(swarm)
	logicalRuntime["services"] = logical
	config["swarmRuntime"] = logicalRuntime
	task.Payload = cloneObject(task.Payload)
	if task.Payload == nil {
		task.Payload = domain.Object{}
	}
	task.Payload["runtimeConfigSnapshot"] = config
	results := map[string]domain.Object{}
	adopted := []RouteRuntimeInput{}
	releases := []func(){}
	defer func() {
		for i := len(releases) - 1; i >= 0; i-- {
			releases[i]()
		}
	}()
	for _, route := range state.Routes {
		if route["applicationId"] != appID || len(objectMapFromAny(route["lastApplied"])) == 0 {
			continue
		}
		input, err := r.routeRuntimeInput(ctx, state, route, false, task)
		if err != nil {
			return nil, err
		}
		for i, service := range input.Services {
			physical := findObjectBy(services, "slotKey", stringValue(service["slotKey"]))
			if physical == nil {
				return nil, errors.New("ROUTE_SERVICE_INVALID")
			}
			copy := cloneObject(service)
			copy["logicalServiceName"] = firstNonEmptyString(stringValue(physical["logicalServiceName"]), stringValue(service["logicalServiceName"]), stringValue(service["serviceName"]))
			copy["serviceName"] = physical["serviceName"]
			input.Services[i] = copy
		}
		input.Generation = stringValue(plan["id"])
		input.Readiness = objectMapFromAny(swarm["readiness"])
		input.Revision = routeRevision(domain.Object{"route": input.Revision, "generation": plan["id"], "services": input.Services})
		release, err := lockDeploymentRoute(ctx, client, input)
		if err != nil {
			return nil, err
		}
		releases = append(releases, release)
		_, exists := providerRoute(current, appID, stringValue(route["id"]))
		legacy, err := prepareGatewayAdoption(ctx, client, input, exists)
		if err != nil {
			return nil, err
		}
		if legacy {
			adopted = append(adopted, input)
		}
		spec, err := tinySLBRouteSpec(ctx, client, input)
		if err != nil {
			return nil, err
		}
		batch.Routes = append(batch.Routes, spec)
		value := routeRuntimeSnapshot(input)
		value["provider"] = "single_node"
		value["generation"] = plan["id"]
		value["lastVerifiedAt"] = domain.Now()
		results[stringValue(route["id"])] = value
	}
	if len(batch.Routes) == 0 {
		return nil, errors.New("APPLICATION_ACTIVE_ROUTE_REQUIRED")
	}
	raw, _ := json.Marshal(batch)
	var frozen domain.Object
	_ = json.Unmarshal(raw, &frozen)
	if err = r.freezeGenerationRoutes(ctx, plan, frozen, results); err != nil {
		return nil, err
	}
	if _, err = provider.SyncRoutes(ctx, batch); err != nil {
		return nil, err
	}
	for _, input := range adopted {
		if err = retireGatewayLegacy(ctx, client, input); err != nil {
			return nil, err
		}
	}
	return results, nil
}
