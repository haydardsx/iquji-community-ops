package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

// GatewayHealth 回读远端实际修订和目标健康，不把桌面缓存当成网关事实。
func (r *Runtime) GatewayHealth(ctx context.Context, serverID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	server := findObject(state.Servers, serverID)
	if server == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	if tinySLBSocket(server) == "" {
		return nil, errors.New("GATEWAY_NOT_INSTALLED")
	}
	secret, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return nil, errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	client, err := sshClient(ctx, server, secret)
	if err != nil {
		return nil, errors.New("GATEWAY_SSH_UNAVAILABLE")
	}
	defer client.Close()
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		return nil, err
	}
	status, err := provider.Status(ctx)
	if err != nil {
		return nil, err
	}
	return domain.Object{"serverId": serverID, "status": publicGatewayHealthForState(status, state, serverID), "checkedAt": domain.Now()}, nil
}

// 逐字段投影业务事实，不交付路由中的内部 mTLS 材料或远端内部来源。
func publicGatewayHealth(status gateway.Status) domain.Object {
	routes := map[string]domain.Object{}
	for id, route := range status.Routes {
		publicTargets := []domain.Object{}
		for _, target := range status.RouteTargets(route) {
			public := domain.Object{"id": target.ID, "slotKey": target.SlotKey, "generation": target.Generation, "address": target.Address, "port": target.Port, "weight": target.Weight, "state": target.State, "health": target.Health}
			if observation, ok := status.TargetHealth(route.ApplicationID, target); ok {
				public["observation"] = observation
			}
			publicTargets = append(publicTargets, public)
		}
		routes[id] = domain.Object{"id": route.ID, "applicationId": route.ApplicationID, "revision": route.Revision, "domains": route.Domains, "rules": route.Rules, "targets": publicTargets, "httpsOnly": route.HTTPSOnly, "redirect": route.Redirect}
	}
	return domain.Object{"driver": status.Driver, "applications": status.Applications, "routes": routes, "targets": status.Targets, "lastError": domain.LogSummary(status.LastError)}
}
