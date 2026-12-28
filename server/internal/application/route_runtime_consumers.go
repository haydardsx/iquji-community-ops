package application

import (
	"context"
	"errors"
	"net"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func frpGatewayOwner(input FrpTunnelExecutionInput) string { return "frp:" + input.Run.ID }
func syncFRPGateway(ctx context.Context, client *ssh.Client, input FrpTunnelExecutionInput, controlOnly bool) error {
	if !frpUsesTraefik(input.Run.Mappings) {
		return nil
	}
	if tinySLBSocket(frpExecutionGateway(input)) == "" {
		return errors.New("GATEWAY_NOT_INSTALLED")
	}
	gatewayClient, closeGateway, err := openFrpGatewayClient(ctx, client, input)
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
	managedContainer, err := inspectManagedFrpsContainer(ctx, client, stringValue(input.Server["id"]))
	if err != nil {
		return err
	}
	if managedContainer.RunID != input.Run.ID || managedContainer.TunnelID != input.Run.TunnelID || managedContainer.State != "running" {
		return errors.New("FRPS_CONTAINER_OWNERSHIP_MISMATCH")
	}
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
		address := serverPublicHost(input.Server)
		if net.ParseIP(address) == nil {
			return errors.New("FRPS_PUBLIC_IP_REQUIRED")
		}
		targets := []gateway.BackendTarget{{ID: managedContainer.ID, SlotKey: mapping.Name, Generation: input.Run.ID, Address: address, Port: port, Weight: 100, State: "active", Health: health}}
		id := input.Run.ID + ":mapping:" + mapping.Name
		if isControl {
			id = input.Run.ID + ":control"
		}
		revision := routeRevision(domain.Object{"run": input.Run.ID, "mapping": mapping, "port": port})
		spec := gateway.RouteSpec{ID: id, ApplicationID: owner, Revision: revision, Domains: []gateway.Domain{{Name: mapping.PublicDomain, TLS: frpMappingEntrypoint(mapping) == "websecure"}}, Rules: []gateway.PathRule{{Path: path, PathHandling: "preserve"}}, Targets: targets}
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
		return errors.New("GATEWAY_NOT_INSTALLED")
	}
	gatewayClient, closeGateway, err := openFrpGatewayClient(ctx, client, input)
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
