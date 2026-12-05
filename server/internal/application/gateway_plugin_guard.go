package application

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

// 业务引用以当前声明和仍可能生效的快照为准，不扫描已清理的发布历史。
func tinySLBBusinessReference(state domain.State, serverID string) bool {
	uses := func(snapshot domain.Object) bool { return snapshot["gatewayServerId"] == serverID }
	for _, route := range state.Routes {
		for _, snapshot := range possibleRouteSnapshots(route) {
			if uses(snapshot) {
				return true
			}
		}
	}
	for _, app := range state.Applications {
		for _, snapshot := range []domain.Object{deployedLocation(app), objectMapFromAny(app["runtimeSnapshot"])} {
			if uses(snapshot) || uses(objectMapFromAny(snapshot["config"])) {
				return true
			}
		}
		generations := objectMapFromAny(app["deploymentGenerations"])
		for _, field := range []string{"current", "previous", "pending"} {
			generation := objectMapFromAny(generations[field])
			if uses(generation) {
				return true
			}
			for _, snapshot := range objectMapFromAny(generation["routeRevisions"]) {
				if uses(objectMapFromAny(snapshot)) {
					return true
				}
			}
			if id := stringValue(generation["id"]); id != "" && uses(findObject(state.ReleasePlans, id)) {
				return true
			}
		}
	}
	for _, server := range state.Servers {
		for _, binding := range domain.JenkinsAccessSnapshots(server) {
			if uses(binding) {
				return true
			}
		}
	}
	for _, asset := range state.Domains {
		if uses(objectMapFromAny(asset["redirect"])) {
			return true
		}
		for _, snapshot := range possibleRouteSnapshots(objectMapFromAny(asset["redirectRuntime"])) {
			if uses(snapshot) {
				return true
			}
		}
	}
	usesDomain := func(mappings []domain.FrpTunnelMapping) bool {
		for _, mapping := range mappings {
			if mapping.PublicDomain != "" {
				return true
			}
		}
		return false
	}
	for _, tunnel := range state.FrpTunnels {
		if domain.FrpGatewayServerID(tunnel.ServerID, tunnel.GatewayServerID, tunnel.Mappings) == serverID && usesDomain(tunnel.Mappings) {
			return true
		}
	}
	for _, run := range state.FrpTunnelRuns {
		if domain.FrpGatewayServerID(run.ServerID, run.GatewayServerID, run.Mappings) == serverID && run.Status.IsActive() && usesDomain(run.Mappings) {
			return true
		}
	}
	return false
}

func guardRemoteTinySLBRemoval(ctx context.Context, client *ssh.Client, in PluginExecutionInput, exists bool) error {
	if in.Manifest.ID != "iquops-tinyslb" {
		return nil
	}
	if exists {
		replicas, err := remotePluginReplicas(ctx, client, pluginServiceName(in.Instance))
		if err != nil {
			return err
		}
		if replicas > 0 {
			result, err := pluginRPC(ctx, client, in, "gateway.status", domain.Object{})
			if err != nil {
				return err
			}
			raw, _ := json.Marshal(result)
			return requireEmptyTinySLBRoutes(raw)
		}
	}
	// 停止后的重试不能为查询而启动服务；同时检查事务快照及仍由 Traefik 提供的配置。
	root := pluginRemoteRoot(in.Instance)
	files := []string{root + "/data/state.json", root + "/data/pending.json", traefikRemoteRoot + "/dynamic/iquops-tinyslb.yml"}
	command := "set -e\nfor iquops_guard_file in " + shellQuotedArguments(files) + "; do\nif test -f \"$iquops_guard_file\"; then cat -- \"$iquops_guard_file\"; elif test -e \"$iquops_guard_file\"; then exit 1; else printf 'null'; fi\nprintf '\\n'\ndone"
	output, err := remoteOutput(ctx, client, command)
	if err != nil || len(output) > 4<<20 {
		return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
	}
	decoder := json.NewDecoder(strings.NewReader(output))
	for range 2 {
		var raw json.RawMessage
		if decoder.Decode(&raw) != nil {
			return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
		}
		if string(raw) != "null" {
			if err = requireEmptyTinySLBRoutes(raw); err != nil {
				return err
			}
		}
	}
	var config struct {
		HTTP struct {
			Routers map[string]json.RawMessage `json:"routers"`
		} `json:"http"`
	}
	if decoder.Decode(&config) != nil || len(config.HTTP.Routers) < 2 {
		return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
	}
	for name := range config.HTTP.Routers {
		if name != "iquops-acme" && name != "iquops-snapshot" {
			return errors.New("PLUGIN_INSTANCE_IN_USE")
		}
	}
	if decoder.Decode(new(any)) != io.EOF {
		return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
	}
	return nil
}

func requireEmptyTinySLBRoutes(raw []byte) error {
	var status gateway.Status
	if json.Unmarshal(raw, &status) != nil || status.Routes == nil {
		return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
	}
	if len(status.Routes) != 0 {
		return errors.New("PLUGIN_INSTANCE_IN_USE")
	}
	if status.LastError != "" {
		return errors.New("PLUGIN_GATEWAY_STATE_UNVERIFIED")
	}
	return nil
}

func clearRemovedTinySLBSocket(state *domain.State, instance domain.Object) {
	if instance["pluginId"] != "iquops-tinyslb" {
		return
	}
	server := findObject(state.Servers, stringValue(instance["serverId"]))
	socket := pluginRemoteRoot(instance) + "/rpc/plugin.sock"
	if server["tinyslbSocket"] == socket {
		delete(server, "tinyslbSocket")
	}
	metrics := serverRuntimeMetrics(server)
	if metrics["tinyslbSocket"] == socket {
		delete(metrics, "tinyslbSocket")
	}
}
