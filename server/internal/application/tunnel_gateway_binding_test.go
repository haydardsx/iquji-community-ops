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
		state.Servers = append(state.Servers, domain.Object{"id": id, "publicHost": "203.0.113.10", "tinyslbSocket": "/run/example.sock", "health": domain.Object{"metrics": domain.Object{"swarmRole": "manager", "swarmVerificationStatus": "verified", "swarmClusterId": "cluster-example"}}})
	}
	return state
}

func TestFrpGatewayBindingDefaultsAndClusterScope(t *testing.T) {
	mappings := []domain.FrpTunnelMapping{{PublicDomain: "app.example.test", PublicScheme: "http"}}
	if domain.FrpGatewayServerID("frps", "", mappings) != "frps" || domain.FrpGatewayServerID("frps", "gateway", nil) != "" {
		t.Fatal("旧域名映射或直连映射的网关归属改变")
	}
	state := tunnelGatewayState()
	if err := validateFrpGatewayBinding(state, "frps", "gateway", mappings); err != nil {
		t.Fatal(err)
	}
	serverRuntimeMetrics(state.Servers[1])["swarmClusterId"] = "other"
	if err := validateFrpGatewayBinding(state, "frps", "gateway", mappings); err == nil || err.Error() != "FRP_GATEWAY_CLUSTER_MISMATCH" {
		t.Fatal("接受了不同集群网关", err)
	}
	if err := validateFrpGatewayTarget(state, "frps", "gateway", mappings); err != nil {
		t.Fatal("缓存集群不一致阻止了重新探测", err)
	}
	delete(state.Servers[1], "tinyslbSocket")
	if err := validateFrpGatewayTarget(state, "frps", "gateway", mappings); err == nil {
		t.Fatal("接受了未安装协调器的独立网关")
	}
}

func TestFrpGatewayLiveNetworkVerificationAndCleanupUsePinnedGateway(t *testing.T) {
	for _, test := range []struct{ name, cluster, network, code string }{
		{"相同集群", "cluster-example", "network-example|overlay|swarm", ""},
		{"错误集群", "other", "network-example|overlay|swarm", "FRP_GATEWAY_CLUSTER_MISMATCH"},
		{"错误网络", "cluster-example", "other|overlay|swarm", "FRP_GATEWAY_NETWORK_MISMATCH"},
	} {
		t.Run(test.name, func(t *testing.T) {
			probe := func(cluster, network string) func(string) (string, uint32) {
				return func(command string) (string, uint32) {
					switch {
					case strings.HasPrefix(command, "docker info"):
						return `{"LocalNodeState":"active","ControlAvailable":true,"NodeID":"node-example","Cluster":{"ID":"` + cluster + `"}}`, 0
					case strings.HasPrefix(command, "docker node inspect"):
						return "203.0.113.10:2377", 0
					case strings.HasPrefix(command, "docker network inspect"):
						return network, 0
					}
					t.Error("出现了核验范围以外的命令", command)
					return "", 1
				}
			}
			frps, server, _ := runtimeProbeSSH(t, probe("cluster-example", "network-example|overlay|swarm"))
			_, gateway, key := runtimeProbeSSH(t, probe(test.cluster, test.network))
			server["id"], gateway["id"] = "frps", "gateway"
			_, closeGateway, err := openFrpGatewayClient(t.Context(), frps, FrpTunnelExecutionInput{Server: server, GatewayServer: gateway, GatewaySSHKey: key}, true)
			if test.code != "" {
				if err == nil || err.Error() != test.code {
					t.Fatal("网关未在激活前阻断", err)
				}
			} else if err != nil {
				t.Fatal(err)
			} else {
				closeGateway()
			}
		})
	}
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
		t.Fatal("破坏了旧同服务器签发路径", err)
	}
}

func TestFrpGatewayRunReferencesSurviveDefinitionChangesAndRestore(t *testing.T) {
	state := tunnelGatewayState()
	run := domain.FrpTunnelRun{ID: "run-example", TunnelID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway", Status: domain.FrpTunnelStatusCleanupRequired, Mappings: []domain.FrpTunnelMapping{{PublicDomain: "app.example.test"}}}
	state.FrpTunnelRuns = []domain.FrpTunnelRun{run}
	if !tinySLBBusinessReference(state, "gateway") || tinySLBBusinessReference(state, "frps") {
		t.Fatal("待清理运行未保护其固定网关或误占穿透服务器的网关")
	}
	if !calculateServerReferenceImpact(state, "gateway").Blocked() || len(sharedEnvironmentUsers(state, []string{"gateway"}, "swarm")) != 1 {
		t.Fatal("固定网关未进入资源依赖")
	}
	conflicts := []domain.RestoreConflict{}
	restored := planRestoreFrpTunnels(domain.EmptyState(), []domain.FrpTunnel{{ID: "tunnel-example", ServerID: "frps", GatewayServerID: "gateway"}}, map[string]string{"frps": "new-frps", "gateway": "new-gateway"}, "upload-example", &conflicts)
	if restored[0].ServerID != "new-frps" || restored[0].GatewayServerID != "new-gateway" {
		t.Fatal("恢复没有重写独立网关引用")
	}
}
