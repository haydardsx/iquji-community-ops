package application

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestFrpGatewayDiscoversTasksAtFRPSAndWritesOnlySelectedGateway(t *testing.T) {
	swarm := `{"LocalNodeState":"active","ControlAvailable":true,"NodeID":"node-example","Cluster":{"ID":"cluster-example"}}`
	frps, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case strings.Contains(command, "{{json .Swarm}}"):
			return swarm, 0
		case strings.Contains(command, ".Swarm.LocalNodeState}}|"):
			return "active|true|node-example", 0
		case strings.HasPrefix(command, "docker node inspect"):
			return "203.0.113.10:2377", 0
		case strings.Contains(command, "{{.Id}}|{{.Driver}}|{{.Scope}}"):
			return "network-example|overlay|swarm", 0
		case strings.HasPrefix(command, "docker service ls"):
			return "service-example|iquops-frps-node-node-example", 0
		case strings.HasPrefix(command, "docker service inspect --format"):
			return `{"iquops.owner":"iquops","iquops.component":"frps","iquops.nodeId":"node-example","iquops.lifecycle":"persistent","iquops.tunnelRunId":"run-example","iquops.tunnelId":"tunnel-example"}` + "\n" + `["node.id==node-example"]` + "\n" + `{"Replicas":1}` + "\n" + "example/frps:pinned", 0
		case strings.HasPrefix(command, "docker service ps"):
			return "task-example", 0
		case strings.HasPrefix(command, "docker inspect --type task"):
			return `[{"ID":"task-example","ServiceID":"service-example","Status":{"State":"running"},"NetworksAttachments":[{"Network":{"ID":"network-example"},"Addresses":["198.51.100.5/24"]}]}]`, 0
		case strings.HasPrefix(command, "docker service inspect"):
			return `[{"ID":"service-example","Spec":{"Mode":{"Replicated":{"Replicas":1}}}}]`, 0
		case strings.HasPrefix(command, "docker network inspect"):
			return "network-example", 0
		}
		t.Error("FRPS 服务器不应接收网关写入", command)
		return "", 1
	})
	synced := []gateway.RouteSpec{}
	_, selected, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		switch {
		case strings.Contains(command, "{{json .Swarm}}"):
			return swarm, 0
		case strings.HasPrefix(command, "docker node inspect"):
			return "203.0.113.11:2377", 0
		case strings.Contains(command, "{{.Id}}|{{.Driver}}|{{.Scope}}"):
			return "network-example|overlay|swarm", 0
		case strings.HasPrefix(command, "curl "):
			body, _ := io.ReadAll(input)
			var request struct {
				Method string
				Params json.RawMessage
			}
			if json.Unmarshal(body, &request) != nil {
				t.Fatal("网关请求不是 JSON")
			}
			if request.Method == "gateway.status" {
				return `{"jsonrpc":"2.0","id":1,"result":{"routes":{}}}` + "\n200", 0
			}
			if request.Method == "gateway.sync_route" {
				var spec gateway.RouteSpec
				if json.Unmarshal(request.Params, &spec) != nil {
					t.Error("网关路由合同无法解析")
				}
				synced = append(synced, spec)
				return `{"jsonrpc":"2.0","id":1,"result":{}}` + "\n200", 0
			}
		}
		t.Error("网关不应承担 FRPS 任务发现", command)
		return "", 1
	})
	server["id"], selected["id"], selected["tinyslbSocket"] = "frps", "gateway", "/run/example.sock"
	input := FrpTunnelExecutionInput{Server: server, GatewayServer: selected, GatewaySSHKey: key, TraefikNetwork: "example-overlay", Run: domain.FrpTunnelRun{ID: "run-example", TunnelID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway", FrpsBindPort: 7000, Mappings: []domain.FrpTunnelMapping{{Name: "http", PublicDomain: "app.example.test", PublicPathPrefix: "/", PublicScheme: "http", FrpsProxyPort: 8080}}}}
	if err := syncFRPGateway(t.Context(), frps, input, "unused", false); err != nil {
		t.Fatal(err)
	}
	if len(synced) != 2 {
		t.Fatal("未同步控制入口和业务入口", len(synced))
	}
	for _, spec := range synced {
		if spec.ApplicationID != "frp:run-example" || len(spec.Targets) != 1 || spec.Targets[0].ID != "task-example" || spec.Targets[0].Address != "198.51.100.5" || len(spec.Sources) != 1 || spec.Sources[0].NetworkID != "network-example" || spec.Sources[0].ServiceID != "service-example" {
			t.Fatal("未使用 FRPS manager 的真实 task 地址与固定服务归属", spec)
		}
	}
}
