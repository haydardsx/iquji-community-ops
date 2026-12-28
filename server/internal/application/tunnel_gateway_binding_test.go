package application

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func tunnelGatewayState() domain.State {
	state := domain.EmptyState()
	for _, id := range []string{"frps", "gateway"} {
		state.Servers = append(state.Servers, domain.Object{"id": id, "publicHost": "203.0.113.10", "health": domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false}}})
	}
	installTunnelTestGateway(&state, "gateway")
	return state
}

func installTunnelTestGateway(state *domain.State, id string) {
	instance := domain.Object{"id": "gateway_" + id, "serverId": id, "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "permissions": []string{}}
	state.PluginInstances = append(state.PluginInstances, instance)
	server := findObject(state.Servers, id)
	server["tinyslbSocket"] = pluginRemoteRoot(instance) + "/rpc/plugin.sock"
	server["health"] = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false}}
}

func TestFrpGatewayBindingDoesNotDependOnSwarmCluster(t *testing.T) {
	mappings := []domain.FrpTunnelMapping{{PublicDomain: "app.example.test", PublicScheme: "http"}}
	if domain.FrpGatewayServerID("frps", "", mappings) != "frps" || domain.FrpGatewayServerID("frps", "gateway", nil) != "" {
		t.Fatal("域名映射默认使用同机网关，直连映射无需网关")
	}
	state := tunnelGatewayState()
	if err := validateFrpGatewayBinding(state, "frps", "", mappings); err == nil || err.Error() != "GATEWAY_NOT_INSTALLED" {
		t.Fatal("缺少同机网关时不能接受域名映射", err)
	}
	installTunnelTestGateway(&state, "frps")
	if err := validateFrpGatewayBinding(state, "frps", "", mappings); err != nil {
		t.Fatal("未指定网关应使用已安装的同机网关", err)
	}
	if err := validateFrpGatewayBinding(state, "frps", "gateway", mappings); err != nil {
		t.Fatal(err)
	}
	serverRuntimeMetrics(state.Servers[1])["swarmClusterId"] = "other"
	if err := validateFrpGatewayBinding(state, "frps", "gateway", mappings); err != nil {
		t.Fatal("FRPS 与网关不应依赖同一 Swarm 集群", err)
	}
	if err := validateFrpGatewayTarget(state, "frps", "gateway", mappings); err != nil {
		t.Fatal("网关关联不应读取 Swarm 集群", err)
	}
	delete(state.Servers[1], "tinyslbSocket")
	if err := validateFrpGatewayTarget(state, "frps", "gateway", mappings); err == nil {
		t.Fatal("接受了未安装协调器的独立网关")
	}
}

func TestFrpGatewayCleanupUsesPinnedGateway(t *testing.T) {
	frps, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		t.Error("清理错误地访问穿透服务器上的网关", command)
		return "", 1
	})
	removed := false
	_, gateway, key := runtimeProbeSSHWithInput(t, func(_ string, input io.Reader) (string, uint32) {
		body, _ := io.ReadAll(input)
		if strings.Contains(string(body), "gateway.status") {
			return `{"jsonrpc":"2.0","id":1,"result":{"routes":{"saved":{"id":"saved","applicationId":"frp:run-example","revision":"old"}}}}` + "\n200", 0
		}
		if !strings.Contains(string(body), "gateway.remove_route") || !strings.Contains(string(body), `"expectedRevision":"old"`) {
			t.Error("清理未核验原归属和修订", string(body))
		}
		removed = true
		return `{"jsonrpc":"2.0","id":1,"result":{}}` + "\n200", 0
	})
	server["id"], gateway["id"], gateway["tinyslbSocket"] = "frps", "gateway", "/run/example.sock"
	input := FrpTunnelExecutionInput{Server: server, GatewayServer: gateway, GatewaySSHKey: key, Run: domain.FrpTunnelRun{ID: "run-example", ServerID: "frps", GatewayServerID: "gateway", Mappings: []domain.FrpTunnelMapping{{PublicDomain: "app.example.test"}}}}
	if err := removeFRPGateway(t.Context(), frps, input); err != nil || !removed {
		t.Fatal("无法清理固定网关", err)
	}
	delete(gateway, "tinyslbSocket")
	if err := removeFRPGateway(t.Context(), frps, input); err == nil {
		t.Fatal("丢失网关注册时伪报清理成功")
	}
}

func TestManagedFrpsGatewayBindingDoesNotProbeSwarmOrOverlay(t *testing.T) {
	frps, server, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		t.Errorf("独立容器网关绑定意外读取 FRPS 的 Swarm 状态: %s", command)
		return "", 1
	})
	_, gateway, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
		t.Errorf("独立容器网关绑定意外读取网关的 Swarm 状态: %s", command)
		return "", 1
	})
	server["id"], gateway["id"] = "frps", "gateway"
	input := FrpTunnelExecutionInput{Server: server, GatewayServer: gateway, GatewaySSHKey: key, Run: domain.FrpTunnelRun{ID: "run-example"}}
	client, closeGateway, err := openFrpGatewayClient(t.Context(), frps, input)
	if err != nil {
		t.Fatalf("独立 FRPS 和网关不应要求 Swarm/overlay: %v", err)
	}
	if client == frps {
		t.Fatal("独立网关绑定没有连接所选网关")
	}
	closeGateway()
}

func TestFrpGatewayCertificatesRequireApprovedDistributionAndIdentity(t *testing.T) {
	state := tunnelGatewayState()
	leaf := &x509.Certificate{Raw: []byte("public-test-certificate"), DNSNames: []string{"*.example.test"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	sum := sha256.Sum256(leaf.Raw)
	fingerprint := hex.EncodeToString(sum[:])
	state.Domains = []domain.Object{{"id": "domain-example", "name": "app.example.test", "certificateId": "certificate-example"}}
	state.Certificates = []domain.Object{{"id": "certificate-example", "status": "valid", "expiresAt": leaf.NotAfter.Format(time.RFC3339), "fingerprint": fingerprint, "domains": leaf.DNSNames, "resolverId": "resolver-example"}}
	state.Resolvers = []domain.Object{{"id": "resolver-example", "ingressId": "ingress-example"}}
	state.Ingresses = []domain.Object{{"id": "ingress-example", "serverIds": []string{"gateway"}}}
	mappings := []domain.FrpTunnelMapping{{PublicDomain: "app.example.test", PublicScheme: "https"}}
	certificates, err := frpGatewayCertificates(state, "frps", "gateway", mappings)
	if err != nil || certificates["app.example.test"] != fingerprint {
		t.Fatal(certificates, err)
	}
	for _, test := range []struct{ host, fingerprint string }{{"wrong.invalid.test", fingerprint}, {"app.example.test", strings.Repeat("0", 64)}} {
		if verifyFrpGatewayCertificate(test.host, test.fingerprint, leaf) == nil {
			t.Fatal("错误域名或指纹被接受")
		}
	}
	if err := verifyFrpGatewayCertificate("app.example.test", fingerprint, leaf); err != nil {
		t.Fatal(err)
	}
	state.Ingresses[0]["serverIds"] = []string{"frps"}
	if _, err := frpGatewayCertificates(state, "frps", "gateway", mappings); err == nil || err.Error() != "FRP_GATEWAY_CERTIFICATE_MISMATCH" {
		t.Fatal("接受未分发到所选网关的证书", err)
	}
	state.Certificates[0]["expiresAt"] = time.Now().Add(-time.Hour).Format(time.RFC3339)
	if _, err := frpGatewayCertificates(state, "frps", "gateway", mappings); err == nil || err.Error() != "FRP_GATEWAY_CERTIFICATE_NOT_READY" {
		t.Fatal("接受过期证书", err)
	}
	if _, err := frpGatewayCertificates(state, "frps", "", mappings); err != nil {
		t.Fatal("同机签发路径不可用", err)
	}
}

func TestFrpGatewayRunReferencesSurviveDefinitionChangesAndRestore(t *testing.T) {
	state := tunnelGatewayState()
	run := domain.FrpTunnelRun{ID: "run-example", TunnelID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway", Status: domain.FrpTunnelStatusCleanupRequired, Mappings: []domain.FrpTunnelMapping{{PublicDomain: "app.example.test"}}}
	state.FrpTunnelRuns = []domain.FrpTunnelRun{run}
	if !tinySLBBusinessReference(state, "gateway") || tinySLBBusinessReference(state, "frps") {
		t.Fatal("待清理运行未保护其固定网关或误占穿透服务器的网关")
	}
	if !calculateServerReferenceImpact(state, "gateway").Blocked() || len(sharedEnvironmentUsers(state, []string{"gateway"}, "docker")) != 2 {
		t.Fatal("固定网关未进入 Docker 资源依赖")
	}
	state.FrpTunnels = []domain.FrpTunnel{{ID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway", Mappings: run.Mappings}}
	if users := sharedEnvironmentUsers(state, []string{"gateway", "frps"}, "swarm"); len(users) != 0 {
		t.Fatal("隧道和独立网关不能计入 Swarm 使用者", users)
	}
	conflicts := []domain.RestoreConflict{}
	restored := planRestoreFrpTunnels(domain.EmptyState(), []domain.FrpTunnel{{ID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway"}}, map[string]string{"frps": "new-frps", "gateway": "new-gateway"}, "upload-example", &conflicts)
	if restored[0].ServerID != "new-frps" || restored[0].GatewayServerID != "new-gateway" {
		t.Fatal("恢复没有重写独立网关引用")
	}
}
