package application

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentImportRecoversVerifiedCertificate(t *testing.T) {
	state := domain.EmptyState()
	server := domain.Object{"id": "new_server", "sshHostFingerprint": "verified"}
	state.Servers = []domain.Object{server}
	remote := discoveredFixture()
	app := objectSlice(remote["applications"])[0]
	route := objectSlice(app["routes"])[0]
	asset := objectSlice(route["domains"])[0]
	mergeDiscovery(&state, server, remote)
	if len(state.Certificates) != 1 || state.Certificates[0]["status"] != "pending" {
		t.Fatal("只识别到路由配置时，证书必须等待 TLS 核验")
	}
	now := time.Now().UTC()
	verified := now.Format(time.RFC3339Nano)
	expiry := now.Add(30 * 24 * time.Hour).Format(time.RFC3339)
	asset["certificateVerification"] = domain.Object{"checkedAt": verified, "expiresAt": expiry}
	mergeDiscovery(&state, server, remote)
	if len(state.Certificates) != 1 {
		t.Fatal("重复盘点创建了额外的证书记录")
	}
	certificate := state.Certificates[0]
	if certificate["status"] != "valid" || certificate["renewalStatus"] != "managed" || certificate["expiresAt"] != expiry || certificate["lastVerifiedAt"] != verified {
		t.Fatal("未恢复已核验的证书状态及到期时间")
	}
	asset["certificateVerification"] = domain.Object{"checkedAt": now.Add(-time.Second).Format(time.RFC3339Nano), "expiresAt": now.Add(time.Hour).Format(time.RFC3339)}
	mergeDiscovery(&state, server, remote)
	delete(asset, "certificateVerification")
	mergeDiscovery(&state, server, remote)
	if state.Certificates[0]["expiresAt"] != expiry || state.Certificates[0]["lastVerifiedAt"] != verified {
		t.Fatal("旧核验或无法核验的结果覆盖了已记录的证书事实")
	}
}

func TestDeploymentCertificateReadsOnlyManagedHostPort(t *testing.T) {
	for _, tc := range []struct {
		name, owner, mode string
		want              int
	}{
		{"受管网关", "iquops", "host", 443},
		{"非受管网关", "other", "host", 0},
		{"路由网格", "iquops", "ingress", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client, _, _ := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
				if strings.Contains(cmd, "docker service inspect --format") && strings.Contains(cmd, ".Spec.EndpointSpec") {
					return tc.owner + `|traefik_gateway|[{"Protocol":"tcp","TargetPort":443,"PublishedPort":443,"PublishMode":"` + tc.mode + `"}]` + "\n__IQUOPS_OK__", 0
				}
				return "", 1
			})
			if got := discoveredTraefikHTTPSPort(context.Background(), client, "iquops-traefik"); got != tc.want {
				t.Fatalf("网关端口 = %d，期望 %d", got, tc.want)
			}
		})
	}
}
