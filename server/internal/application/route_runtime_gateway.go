package application

import (
	"context"
	"errors"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func tinySLBSocket(server domain.Object) string {
	return firstNonEmptyString(stringValue(server["tinyslbSocket"]), stringValue(serverRuntimeMetrics(server)["tinyslbSocket"]))
}
func remoteGatewayProvider(client *ssh.Client, server domain.Object) (gateway.GatewayProvider, error) {
	socket := tinySLBSocket(server)
	if !path.IsAbs(socket) || path.Clean(socket) != socket || strings.ContainsAny(socket, "\r\n\x00") {
		return nil, errors.New("GATEWAY_SOCKET_INVALID")
	}
	rpc := &gateway.RPCClient{Client: &http.Client{Transport: newGatewaySSHTransport(client, socket)}}
	return &gateway.SingleNodeGatewayAdapter{GatewayProvider: rpc}, nil
}
func applyTinySLBRoute(ctx context.Context, input RouteRuntimeInput, removing bool) (domain.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()
	client, err := sshClient(ctx, input.Gateway, input.SSHKey)
	if err != nil {
		return nil, errors.New("ROUTE_SSH_UNAVAILABLE")
	}
	defer client.Close()
	provider, err := remoteGatewayProvider(client, input.Gateway)
	if err != nil {
		return nil, err
	}
	releaseGateway, err := lockGatewayMutation(ctx, client)
	if err != nil {
		return nil, err
	}
	defer releaseGateway()
	release, err := lockDeploymentRoute(ctx, client, input)
	if err != nil {
		return nil, err
	}
	defer release()
	current, err := provider.Status(ctx)
	if err != nil {
		return nil, err
	}
	existing, exists := providerRoute(current, routeOwner(input), stringValue(input.Route["id"]))
	legacy, err := prepareGatewayAdoption(ctx, client, input, exists)
	if err != nil {
		return nil, err
	}
	if removing {
		if !exists && legacy {
			if err = retireGatewayLegacy(ctx, client, input); err != nil {
				return nil, err
			}
			return routeRuntimeSnapshot(input), nil
		}
		_, err = provider.RemoveRoute(ctx, gateway.RouteKey{ApplicationID: routeOwner(input), ID: stringValue(input.Route["id"])}, input.Revision)
		if err != nil {
			return nil, err
		}
		// 仅移除当前入口已接管的旧配置，防止删除其他入口上的路由。
		if legacy {
			err = retireGatewayLegacy(ctx, client, input)
		}
		if err != nil {
			return nil, err
		}
		return routeRuntimeSnapshot(input), nil
	}
	spec, err := tinySLBRouteSpec(ctx, client, input)
	if err != nil {
		return nil, err
	}
	if !exists {
		spec.ExpectedRevision = ""
	} else if existing.Revision == spec.Revision {
		spec.ExpectedRevision = existing.Revision
	}
	if _, err = provider.SyncRoute(ctx, spec); err != nil {
		return nil, err
	}
	if legacy {
		if err = retireGatewayLegacy(ctx, client, input); err != nil {
			return routeRuntimeSnapshot(input), err
		}
	}
	snapshot := routeRuntimeSnapshot(input)
	snapshot["provider"] = "single_node"
	snapshot["lastVerifiedAt"] = domain.Now()
	return snapshot, nil
}
func routeOwner(input RouteRuntimeInput) string {
	if input.ApplicationID != "" {
		return input.ApplicationID
	}
	return "domain:" + stringValue(input.Route["id"])
}
func tinySLBRouteSpec(ctx context.Context, client *ssh.Client, input RouteRuntimeInput) (gateway.RouteSpec, error) {
	spec := gateway.RouteSpec{ID: stringValue(input.Route["id"]), ApplicationID: routeOwner(input), Revision: input.Revision, Marker: deploymentRouteMarker(input.Route)}
	for _, snapshot := range possibleRouteSnapshots(input.Route) {
		if snapshot["gatewayServerId"] == input.Gateway["id"] {
			spec.ExpectedRevision = stringValue(snapshot["revision"])
			break
		}
	}
	for _, d := range input.Domains {
		spec.Domains = append(spec.Domains, gateway.Domain{ID: stringValue(d["id"]), Name: stringValue(d["name"]), TLS: d["tls"] == true, Upgrade: d["inheritedUpgrade"] == true})
	}
	for _, r := range input.Rules {
		spec.Rules = append(spec.Rules, gateway.PathRule{Path: stringValue(r["path"]), PathHandling: stringValue(r["pathHandling"]), RewriteTargetPath: stringValue(r["rewriteTargetPath"])})
	}
	if len(input.Redirect) > 0 {
		spec.Redirect = &gateway.Redirect{Scheme: stringValue(input.Redirect["scheme"]), TargetHost: stringValue(input.Redirect["targetHost"]), TargetPort: int(numberValue(input.Redirect["targetPort"])), Permanent: input.Redirect["mode"] == "permanent"}
		return spec, nil
	}
	backends, err := inspectRouteBackends(ctx, client, input)
	if err != nil {
		return spec, err
	}
	health := gateway.HealthPolicy{Path: stringValue(input.Readiness["path"])}
	for _, v := range objectSliceValues(input.Readiness["statusCodes"]) {
		health.StatusCodes = append(health.StatusCodes, int(numberValue(v)))
	}
	if health.Path == "" || len(health.StatusCodes) == 0 {
		return spec, errors.New("APPLICATION_READINESS_REQUIRED")
	}
	for _, backend := range backends {
		targets, err := inspectGatewayTasks(ctx, client, input, backend, health)
		if err != nil {
			return spec, err
		}
		spec.Targets = append(spec.Targets, targets...)
		spec.Sources = append(spec.Sources, gateway.BackendSource{ServiceName: stringValue(backend["name"]), LogicalServiceName: stringValue(backend["logicalServiceName"]), PortName: stringValue(backend["portName"]), ServiceID: stringValue(backend["serviceId"]), NetworkID: stringValue(backend["networkId"]), SlotKey: stringValue(backend["slotKey"]), Generation: input.Generation, Port: int(numberValue(backend["port"])), Weight: int(numberValue(backend["weight"])), Replicas: int(numberValue(backend["replicas"])), Health: health})
	}
	return spec, nil
}
func objectSliceValues(raw any) []any {
	if values, ok := raw.([]any); ok {
		return values
	}
	values := []any{}
	if ints, ok := raw.([]int); ok {
		for _, v := range ints {
			values = append(values, v)
		}
	}
	return values
}
