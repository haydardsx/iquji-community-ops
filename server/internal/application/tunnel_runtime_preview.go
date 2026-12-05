package application

import (
	"context"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"net"
	"strconv"
	"strings"
	"time"
)

func previewLocalTunnelPorts(ctx context.Context, mappings []domain.FrpTunnelMapping) []runtimeReadinessCheck {
	checks := make([]runtimeReadinessCheck, 0, len(mappings))
	for _, mapping := range mappings {
		endpoint := net.JoinHostPort(mapping.LocalHost, strconv.Itoa(mapping.LocalPort))
		target := domain.Resource("frp_mapping", mapping.Name, mapping.Name)
		code := "LOCAL_TCP_PORT_UNREACHABLE:" + mapping.Name
		if err := verifyTCPPort(ctx, mapping.LocalHost, mapping.LocalPort, 2*time.Second); err != nil {
			checks = append(checks, runtimeReadinessCheck{
				Code:    code,
				Target:  target,
				Passed:  false,
				Summary: "LOCAL_TCP_PORT_UNREACHABLE:" + endpoint,
				Details: domain.Object{"endpoint": endpoint, "mapping": mapping.Name},
			})
			continue
		}
		checks = append(checks, runtimeReadinessCheck{
			Code:    code,
			Target:  target,
			Passed:  true,
			Summary: "local tcp port reachable " + endpoint,
			Details: domain.Object{"endpoint": endpoint, "mapping": mapping.Name},
		})
	}
	return checks
}

func (r *Runtime) previewRemoteTunnelRuntime(ctx context.Context, server domain.Object, useTraefik bool) []runtimeReadinessCheck {
	reply, err := r.probeServerRuntime(ctx, stringValue(server["id"]), false)
	if err != nil {
		code := stableErrorCode(err, "SERVER_RUNTIME_PROBE_FAILED")
		return []runtimeReadinessCheck{{
			Code:    code,
			Target:  serverResourceRef(server),
			Passed:  false,
			Summary: code,
		}}
	}
	probe := objectMapFromAny(reply["serverRuntime"])
	return frpTunnelRuntimeReadiness(server, objectMapFromAny(probe["metrics"]), useTraefik)
}

// 预检使用本次服务器回读，Traefik 仅用于已绑定域名的映射。
func frpTunnelRuntimeReadiness(server domain.Object, metrics domain.Object, useTraefik bool) []runtimeReadinessCheck {
	target := serverResourceRef(server)
	swarmRole := strings.ToLower(stringValue(metrics["swarmRole"]))
	traefikCode := "TRAEFIK_GATEWAY_REQUIRED"
	if metrics["traefik"] != true && stringValue(metrics["traefikStatus"]) != "missing" {
		traefikCode = "TRAEFIK_GATEWAY_UNAVAILABLE"
	}
	frpsStatus := stringValue(metrics["frpsStatus"])
	frpsReady := frpsStatus == "installed" && metrics["frps"] == true
	frpsCode := "FRPS_INSTALLATION_UNAVAILABLE"
	switch {
	case frpsReady:
		frpsCode = "FRPS_INSTALLED"
	case frpsStatus == "missing":
		frpsCode = "FRPS_NOT_INSTALLED"
	case frpsStatus == "running":
		frpsCode = "FRPS_ALREADY_IN_USE"
	}
	checks := []runtimeReadinessCheck{
		{
			Code:    "SSH_CONNECT_FAILED",
			Target:  target,
			Passed:  metrics["ssh"] == true,
			Summary: "server SSH is reachable",
			Details: domain.Object{"capability": "ssh"},
		},
		{
			Code:    "REMOTE_DOCKER_UNAVAILABLE",
			Target:  target,
			Passed:  metrics["docker"] == true,
			Summary: "remote Docker is available",
			Details: domain.Object{"capability": "docker"},
		},
		{
			Code:    "FRP_SWARM_MANAGER_REQUIRED",
			Target:  target,
			Passed:  metrics["swarm"] == true && swarmRole == "manager",
			Summary: "服务器必须是活动的 Swarm manager",
			Details: domain.Object{"capability": "swarm", "swarmRole": swarmRole},
		},
		{
			Code: frpsCode, Target: target, Passed: frpsReady,
			Summary: "检查服务器上的受管 FRPS", Details: domain.Object{"capability": "frps", "frpsStatus": frpsStatus},
		},
	}
	if useTraefik {
		checks = append(checks, runtimeReadinessCheck{
			Code: traefikCode, Target: target, Passed: metrics["traefik"] == true,
			Summary: "检查域名映射所需的 Traefik 网关", Details: domain.Object{"capability": "traefik", "traefikStatus": stringValue(metrics["traefikStatus"])},
		})
	}
	return checks
}
