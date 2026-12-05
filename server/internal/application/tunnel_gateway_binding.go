package application

import (
	"context"
	"errors"
	"strings"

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
	if gatewayID == "" || gatewayID == serverID {
		return nil
	}
	gateway := findObject(state.Servers, gatewayID)
	if gateway == nil {
		return errors.New("FRP_GATEWAY_SERVER_NOT_FOUND")
	}
	if tinySLBSocket(gateway) == "" {
		return errors.New("GATEWAY_NOT_INSTALLED")
	}
	for _, instance := range state.PluginInstances {
		if instance["serverId"] == gatewayID && instance["pluginId"] == "iquops-tinyslb" && instance["status"] != "running" {
			return errors.New("GATEWAY_NOT_INSTALLED")
		}
	}
	return nil
}

func validateFrpGatewayBinding(state domain.State, serverID, gatewayID string, mappings []domain.FrpTunnelMapping) error {
	if err := validateFrpGatewayTarget(state, serverID, gatewayID, mappings); err != nil {
		return err
	}
	gatewayID = domain.FrpGatewayServerID(serverID, gatewayID, mappings)
	if gatewayID == "" || gatewayID == serverID {
		return nil
	}
	left, right := serverRuntimeMetrics(findObject(state.Servers, serverID)), serverRuntimeMetrics(findObject(state.Servers, gatewayID))
	if left["swarmRole"] != "manager" || right["swarmRole"] != "manager" || left["swarmVerificationStatus"] != "verified" || right["swarmVerificationStatus"] != "verified" || stringValue(left["swarmClusterId"]) == "" || left["swarmClusterId"] != right["swarmClusterId"] {
		return errors.New("FRP_GATEWAY_CLUSTER_MISMATCH")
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
	if id != run.ServerID && tinySLBSocket(server) == "" {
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
	checks := []runtimeReadinessCheck{{Code: "TRAEFIK_GATEWAY_REQUIRED", Target: serverResourceRef(server), Passed: metrics["traefik"] == true, Summary: "检查绑定网关的入口驱动"}}
	fresh, err := r.Store.LoadState(ctx)
	if err != nil {
		return append(checks, runtimeReadinessCheck{Code: "FRP_GATEWAY_CLUSTER_MISMATCH", Target: serverResourceRef(server), Summary: "无法核验共享集群"})
	}
	err = validateFrpGatewayBinding(fresh, draft.ServerID, draft.GatewayServerID, draft.Mappings)
	checks = append(checks, runtimeReadinessCheck{Code: "FRP_GATEWAY_CLUSTER_MISMATCH", Target: serverResourceRef(server), Passed: err == nil, Summary: "穿透实例与网关必须位于同一已核验 Swarm 集群"})
	return checks
}

// FRPS 客户端仅负责任务发现；网关只接收同一 overlay 的真实 task 地址。
func openFrpGatewayClient(ctx context.Context, frps *ssh.Client, input FrpTunnelExecutionInput, verifyNetwork bool) (*ssh.Client, func(), error) {
	server := frpExecutionGateway(input)
	if stringValue(server["id"]) == stringValue(input.Server["id"]) {
		return frps, func() {}, nil
	}
	gateway, err := sshClient(ctx, server, input.GatewaySSHKey)
	if err != nil {
		return nil, nil, err
	}
	closeGateway := func() { _ = gateway.Close() }
	if verifyNetwork {
		left, lerr := readRemoteSwarmStatus(ctx, frps, "")
		right, rerr := readRemoteSwarmStatus(ctx, gateway, "")
		if lerr != nil || rerr != nil || !left.Active || !right.Active || !left.ControlAvailable || !right.ControlAvailable || left.ClusterID == "" || left.ClusterID != right.ClusterID {
			closeGateway()
			return nil, nil, errors.New("FRP_GATEWAY_CLUSTER_MISMATCH")
		}
		command := "docker network inspect " + shellQuote(frpTraefikNetwork(input)) + " --format '{{.Id}}|{{.Driver}}|{{.Scope}}'"
		ln, le := remoteOutput(ctx, frps, command)
		rn, re := remoteOutput(ctx, gateway, command)
		if le != nil || re != nil || strings.TrimSpace(ln) != strings.TrimSpace(rn) || !strings.HasSuffix(strings.TrimSpace(ln), "|overlay|swarm") || strings.HasPrefix(strings.TrimSpace(ln), "|") {
			closeGateway()
			return nil, nil, errors.New("FRP_GATEWAY_NETWORK_MISMATCH")
		}
	}
	return gateway, closeGateway, nil
}
