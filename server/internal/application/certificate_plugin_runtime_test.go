package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestCertificatePluginOwnerRequiresMatchingInstanceAndGateway(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "server_one"}, {"id": "server_two"}}
	state.PluginInstances = []domain.Object{{"id": "cert_plugin", "pluginId": "iquops-cert", "serverId": "server_one"}, {"id": "other_plugin", "pluginId": "iquops-cert", "serverId": "server_two"}}
	state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
	state.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"server_one"}}}
	certificate := domain.Object{"id": "certificate", "domains": []string{"app.example.test"}, "resolverId": "resolver", "signingPluginInstanceId": "cert_plugin", "signingOwnerId": "forged"}
	if err := validateCertificatePluginOwner(state, certificate, nil); err != nil {
		t.Fatal(err)
	}
	if _, ok := certificate["signingOwnerId"]; ok {
		t.Fatal("客户端不能伪造已切换负责人")
	}
	certificate["signingPluginInstanceId"] = "other_plugin"
	if err := validateCertificatePluginOwner(state, certificate, nil); err == nil || err.Error() != "CERTIFICATE_OWNER_GATEWAY_REQUIRED" {
		t.Fatalf("不能跨服务器引用未授权socket：%v", err)
	}
	certificate["signingPluginInstanceId"] = "cert_plugin"
	existing := cloneObject(certificate)
	existing["signingOwnerId"] = "other_plugin"
	if err := validateCertificatePluginOwner(state, certificate, existing); err == nil || err.Error() != "CERTIFICATE_OWNER_MIGRATION_REQUIRED" {
		t.Fatalf("不能静默切换已生效负责人：%v", err)
	}
}

func TestCertificatePluginOwnerRejectsCompetingDomain(t *testing.T) {
	state := domain.EmptyState()
	state.PluginInstances = []domain.Object{{"id": "cert_plugin", "pluginId": "iquops-cert", "serverId": "server_one"}}
	state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
	state.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"server_one"}}}
	state.Certificates = []domain.Object{{"id": "legacy", "domains": []string{"app.example.test"}}}
	certificate := domain.Object{"id": "candidate", "domains": []string{"app.example.test"}, "resolverId": "resolver", "signingPluginInstanceId": "cert_plugin"}
	if err := validateCertificatePluginOwner(state, certificate, nil); err == nil || err.Error() != "CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER" {
		t.Fatalf("未阻止多个签发负责人：%v", err)
	}
	state.Certificates[0]["signingReleasedAt"] = "2026-01-01T00:00:00Z"
	if err := validateCertificatePluginOwner(state, certificate, nil); err != nil {
		t.Fatal("旧资产已释放负责人时应允许新资产签发", err)
	}
}

func TestCertificateGatewayProbeUsesConfiguredIngressAddress(t *testing.T) {
	http, https, err := certificateGatewayAddresses(domain.Object{"publicHost": "2001:db8::1"}, 8080, 8443)
	if err != nil || http != "[2001:db8::1]:8080" || https != "[2001:db8::1]:8443" {
		t.Fatal(http, https, err)
	}
	if _, _, err = certificateGatewayAddresses(domain.Object{}, 0, 0); err == nil {
		t.Fatal("缺入口地址不得退回Swarm VIP")
	}
	server := domain.Object{"publicHost": "gateway.example.test", "health": domain.Object{"metrics": domain.Object{"traefikHttpPort": 9080, "traefikHttpsPort": 9443}}}
	http, https, err = certificateGatewayAddresses(server, 80, 443)
	if err != nil || http != "gateway.example.test:9080" || https != "gateway.example.test:9443" {
		t.Fatal("接管必须使用实际受管入口端口", http, https, err)
	}
}
