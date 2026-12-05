package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func (r *Runtime) guardGenerationCleanup(ctx context.Context, state domain.State, app domain.Object, serviceIDs []string) (func(), error) {
	if len(serviceIDs) == 0 {
		return func() {}, nil
	}
	config := runtimeLocationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(app["id"])))
	server := findObject(state.Servers, stringValue(config["gatewayServerId"]))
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
	release, err := lockGatewayMutation(ctx, client)
	if err != nil {
		_ = client.Close()
		return nil, err
	}
	close := func() { release(); _ = client.Close() }
	provider, err := remoteGatewayProvider(client, server)
	if err == nil {
		var status gateway.Status
		status, err = provider.Status(ctx)
		if err == nil {
			err = checkGenerationCleanupRoutes(status, serviceIDs)
		}
	}
	if err != nil {
		close()
		return nil, err
	}
	return close, nil
}

func checkGenerationCleanupRoutes(status gateway.Status, serviceIDs []string) error {
	for _, route := range status.Routes {
		for _, source := range route.Sources {
			if containsString(serviceIDs, source.ServiceID) {
				return errors.New("APPLICATION_GENERATION_ACTIVE")
			}
		}
	}
	return nil
}
