package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func frpPublicMappingServer(state domain.State, server domain.Object, gatewayID string, mapping domain.FrpTunnelMapping) domain.Object {
	if mapping.PublicDomain != "" && gatewayID != "" {
		return findObject(state.Servers, gatewayID)
	}
	return server
}

func frpExecutionGateway(input FrpTunnelExecutionInput) domain.Object {
	if len(input.GatewayServer) > 0 {
		return input.GatewayServer
	}
	return input.Server
}

func validateFrpGatewayTarget(state domain.State, serverID, gatewayID string, mappings []domain.FrpTunnelMapping) error {
	gatewayID = domain.FrpGatewayServerID(serverID, gatewayID, mappings)
	if gatewayID == "" {
		return nil
	}
	if !legacyCapabilityEnabled(state, "gateway") {
		return errors.New("GATEWAY_NOT_INSTALLED")
	}
	if findObject(state.Servers, gatewayID) == nil {
		return errors.New("FRP_GATEWAY_SERVER_NOT_FOUND")
	}
	_, err := readyGatewayInstance(state, gatewayID)
	return err
}

func validateFrpGatewayBinding(state domain.State, serverID, gatewayID string, mappings []domain.FrpTunnelMapping) error {
	if err := validateFrpGatewayTarget(state, serverID, gatewayID, mappings); err != nil {
		return err
	}
	gatewayID = domain.FrpGatewayServerID(serverID, gatewayID, mappings)
	if gatewayID == "" || gatewayID == serverID {
		return nil
	}
	_, err := frpGatewayCertificates(state, serverID, gatewayID, mappings)
	return err
}

func (r *Runtime) frpGatewayExecutionBinding(ctx context.Context, state domain.State, run domain.FrpTunnelRun, starting bool) (domain.Object, string, error) {
	id := domain.FrpGatewayServerID(run.ServerID, run.GatewayServerID, run.Mappings)
	if id == "" {
		return nil, "", nil
	}
	if starting {
		if err := validateFrpGatewayBinding(state, run.ServerID, id, run.Mappings); err != nil {
			return nil, "", err
		}
	}
	server := findObject(state.Servers, id)
	if server == nil {
		return nil, "", errors.New("FRP_GATEWAY_SERVER_NOT_FOUND")
	}
	if tinySLBSocket(server) == "" {
		return nil, "", errors.New("GATEWAY_NOT_INSTALLED")
	}
	key, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return nil, "", errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	return cloneObject(server), key, nil
}

func (r *Runtime) previewSeparateFrpGateway(ctx context.Context, state domain.State, draft frpTunnelDraft) []runtimeReadinessCheck {
	server := findObject(state.Servers, draft.GatewayServerID)
	reply, err := r.probeServerRuntime(ctx, draft.GatewayServerID, false)
	if err != nil {
		return []runtimeReadinessCheck{{Code: stableErrorCode(err, "SERVER_RUNTIME_PROBE_FAILED"), Target: serverResourceRef(server), Summary: "网关服务器探测失败"}}
	}
	metrics := objectMapFromAny(objectMapFromAny(reply["serverRuntime"])["metrics"])
	code := "TRAEFIK_GATEWAY_REQUIRED"
	if metrics["traefik"] != true && stringValue(metrics["traefikStatus"]) != "missing" {
		code = "TRAEFIK_GATEWAY_UNAVAILABLE"
	}
	checks := []runtimeReadinessCheck{{Code: code, Target: serverResourceRef(server), Passed: metrics["traefik"] == true, Summary: "检查绑定网关的入口驱动"}}
	fresh, err := r.Store.LoadState(ctx)
	if err != nil {
		return append(checks, runtimeReadinessCheck{Code: "FRP_GATEWAY_BINDING_UNAVAILABLE", Target: serverResourceRef(server), Summary: "无法核验绑定网关"})
	}
	err = validateFrpGatewayBinding(fresh, draft.ServerID, draft.GatewayServerID, draft.Mappings)
	checks = append(checks, runtimeReadinessCheck{Code: "FRP_GATEWAY_BINDING_UNAVAILABLE", Target: serverResourceRef(server), Passed: err == nil, Summary: "核验独立网关绑定和证书状态"})
	return checks
}

// FRPS 和网关通过可达地址通信，各自使用独立 Docker 容器。
func openFrpGatewayClient(ctx context.Context, frps *ssh.Client, input FrpTunnelExecutionInput) (*ssh.Client, func(), error) {
	server := frpExecutionGateway(input)
	if stringValue(server["id"]) == stringValue(input.Server["id"]) {
		return frps, func() {}, nil
	}
	gateway, err := sshClient(ctx, server, input.GatewaySSHKey)
	if err != nil {
		return nil, nil, err
	}
	closeGateway := func() { _ = gateway.Close() }
	return gateway, closeGateway, nil
}
