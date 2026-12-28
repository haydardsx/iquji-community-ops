package application

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestManagedFrpGatewayUsesReachableHostTargetWithoutSwarm(t *testing.T) {
	frps, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case strings.HasPrefix(command, "docker container ls "):
			return "container-example|iquops-frps-node-frps", 0
		case strings.HasPrefix(command, "docker container inspect --format "):
			return `{"iquops.owner":"iquops","iquops.component":"frps","iquops.serverId":"frps","iquops.lifecycle":"persistent","iquops.tunnelRunId":"run-example","iquops.tunnelId":"tunnel-example"}` + "\nrunning\nregistry.example.test/frps:v1", 0
		}
		t.Error("FRPS 服务器不应使用 Swarm 或写入网关", command)
		return "", 1
	})
	synced := []gateway.RouteSpec{}
	_, selected, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
		if strings.HasPrefix(command, "curl ") {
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
			return "", 1
		}
		t.Error("网关不应承担 FRPS Swarm 任务发现", command)
		return "", 1
	})
	server["id"], selected["id"], selected["tinyslbSocket"] = "frps", "gateway", "/run/example.sock"
	input := FrpTunnelExecutionInput{Server: server, GatewayServer: selected, GatewaySSHKey: key, Run: domain.FrpTunnelRun{ID: "run-example", TunnelID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway", FrpsBindPort: 7000, Mappings: []domain.FrpTunnelMapping{{Name: "http", PublicDomain: "app.example.test", PublicPathPrefix: "/", PublicScheme: "http", FrpsProxyPort: 8080}}}}
	if err := syncFRPGateway(t.Context(), frps, input, false); err != nil {
		t.Fatal(err)
	}
	if len(synced) != 2 {
		t.Fatal("未同步控制入口和业务入口", len(synced))
	}
	for _, spec := range synced {
		if spec.ApplicationID != "frp:run-example" || len(spec.Targets) != 1 || spec.Targets[0].ID != "container-example" || spec.Targets[0].Address != "127.0.0.1" || len(spec.Sources) != 0 {
			t.Fatal("未使用 FRPS 服务器 publicHost 的独立容器目标", spec)
		}
	}
}
