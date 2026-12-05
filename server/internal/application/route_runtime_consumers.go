package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func frpGatewayOwner(input FrpTunnelExecutionInput) string { return "frp:" + input.Run.ID }
func syncFRPGateway(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput, serviceName string, controlOnly bool) error {
	if !frpUsesTraefik(input.Run.Mappings) {
		return nil
	}
	if tinySLBSocket(frpExecutionGateway(input)) == "" {
		if domain.FrpGatewayServerID(input.Run.ServerID, input.Run.GatewayServerID, input.Run.Mappings) != input.Run.ServerID {
			return errors.New("GATEWAY_NOT_INSTALLED")
		}
		return nil
	}
	gatewayClient, closeGateway, err := openFrpGatewayClient(ctx, client, input, true)
	if err != nil {
		return err
	}
	defer closeGateway()
	p, err := remoteGatewayProvider(gatewayClient, frpExecutionGateway(input))
	if err != nil {
		return err
	}
	current, err := p.Status(ctx)
	if err != nil {
		return err
	}
	// 旧调用者可能只持有运行对象；固定安装服务由受管身份重新核对。
	nodeID, err := frpSwarmManagerNodeID(ctx, client)
	if err != nil {
		return err
	}
	managed, err := inspectManagedFrps(ctx, client, nodeID)
	if err != nil {
		return err
	}
	if managed.RunID != input.Run.ID || managed.labels["iquops.tunnelId"] != input.Run.TunnelID {
		return errors.New("FRPS_SERVICE_OWNERSHIP_MISMATCH")
	}
	serviceName = managed.Service
	owner := frpGatewayOwner(input)
	mappings := []domain.FrpTunnelMapping{}
	control := frpControlMapping(input)
	if control.PublicDomain != "" {
		control.Name = "control"
		control.PublicPathPrefix = "/~!frp"
		mappings = append(mappings, control)
	}
	if !controlOnly {
		for _, mapping := range input.Run.Mappings {
			if mapping.PublicDomain != "" {
				mappings = append(mappings, mapping)
			}
		}
	}
	for index, mapping := range mappings {
		port := frpMappingProxyPort(mapping)
		path := frpMappingPublicPathPrefix(mapping)
		isControl := index == 0 && control.PublicDomain != ""
		if isControl {
			port = input.Run.FrpsBindPort
			path = "/~!frp"
		}
		health := gateway.HealthPolicy{Protocol: "tcp"}
		backend := domain.Object{"name": serviceName, "slotKey": mapping.Name, "port": port, "weight": 100}
		rt := RouteRuntimeInput{Network: frpTraefikNetwork(input), Generation: input.Run.ID}
		targets, err := inspectGatewayTasks(ctx, client, rt, backend, health)
		if err != nil {
			return err
		}
		id := input.Run.ID + ":mapping:" + mapping.Name
		if isControl {
			id = input.Run.ID + ":control"
		}
		revision := routeRevision(domain.Object{"run": input.Run.ID, "mapping": mapping, "port": port})
		spec := gateway.RouteSpec{ID: id, ApplicationID: owner, Revision: revision, Domains: []gateway.Domain{{Name: mapping.PublicDomain, TLS: frpMappingEntrypoint(mapping) == "websecure"}}, Rules: []gateway.PathRule{{Path: path, PathHandling: "preserve"}}, Targets: targets, Sources: []gateway.BackendSource{{Component: "frps", OwnerID: input.Run.ID, ServiceID: stringValue(backend["serviceId"]), NetworkID: stringValue(backend["networkId"]), SlotKey: mapping.Name, Generation: input.Run.ID, Port: port, Weight: 100, Replicas: 1, Health: health}}}
		if old, ok := providerRoute(current, owner, id); ok {
			spec.ExpectedRevision = old.Revision
		}
		if _, err = p.SyncRoute(ctx, spec); err != nil {
			return err
		}
	}
	return nil
}
func removeFRPGateway(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput) error {
	if !frpUsesTraefik(input.Run.Mappings) {
		return nil
	}
	if tinySLBSocket(frpExecutionGateway(input)) == "" {
		if domain.FrpGatewayServerID(input.Run.ServerID, input.Run.GatewayServerID, input.Run.Mappings) != input.Run.ServerID {
			return errors.New("GATEWAY_NOT_INSTALLED")
		}
		return nil
	}
	gatewayClient, closeGateway, err := openFrpGatewayClient(ctx, client, input, false)
	if err != nil {
		return err
	}
	defer closeGateway()
	p, err := remoteGatewayProvider(gatewayClient, frpExecutionGateway(input))
	if err != nil {
		return err
	}
	current, err := p.Status(ctx)
	if err != nil {
		return err
	}
	owner := frpGatewayOwner(input)
	for _, route := range current.Routes {
		if route.ApplicationID == owner {
			if _, err = p.RemoveRoute(ctx, gateway.RouteKey{ApplicationID: owner, ID: route.ID}, route.Revision); err != nil {
				return err
			}
		}
	}
	return nil
}
