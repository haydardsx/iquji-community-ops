package application

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/pluginhost"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestCertificateEABRequiresApprovedReferences(t *testing.T) {
	bindings := []plugins.HostBinding{{Name: "eab-kid", SecretRef: "secret-kid"}, {Name: "eab-hmac-key", SecretRef: "secret-key"}}
	config := domain.Object{"provider": "zerossl", "eabEnabled": true}
	if err := validateCertificateAuthorityConfig(config, bindings, nil); err == nil || err.Error() != "CERTIFICATE_EAB_PERMISSION_REQUIRED" {
		t.Fatal(err)
	}
	if err := validateCertificateAuthorityConfig(config, bindings[:1], []string{"certificate-eab"}); err == nil || err.Error() != "CERTIFICATE_EAB_SECRET_REQUIRED" {
		t.Fatal(err)
	}
	if err := validateCertificateAuthorityConfig(config, bindings, []string{"certificate-eab"}); err != nil {
		t.Fatal(err)
	}
	input := PluginExecutionInput{Manifest: plugins.Manifest{ID: "iquops-cert"}, Permissions: []string{"certificate-eab"}, HostPolicy: pluginhost.Policy{Bindings: bindings, Secrets: map[string]string{"secret-kid": "sensitive-kid", "secret-key": "dGVzdC1vbmx5"}}}
	params, err := certificateConfigurationParameters(input, config)
	if err != nil {
		t.Fatal(err)
	}
	if params["eab"] == nil || config["eab"] != nil {
		t.Fatal("秘密只应放入可信RPC材料参数")
	}
	raw, _ := json.Marshal(config)
	if strings.Contains(string(raw), "sensitive") {
		t.Fatal("普通配置泄露秘密")
	}
	input.Permissions = nil
	if _, err = certificateConfigurationParameters(input, config); err == nil {
		t.Fatal("执行时撤销权限必须阻断")
	}
}

func TestCertificateOwnerPreventsPluginRemovalWithoutIngress(t *testing.T) {
	instance := domain.Object{"id": "owner", "pluginId": "iquops-cert"}
	state := domain.State{Certificates: []domain.Object{{"id": "cert", "signingPluginInstanceId": "owner"}}}
	if err := pluginRemovalGuard(state, instance); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("无入口也不能遗留续期负责人", err)
	}
	state.Certificates[0]["signingPluginInstanceId"] = ""
	if err := pluginRemovalGuard(state, instance); err != nil {
		t.Fatal(err)
	}
}

func TestPluginACMECertificateCanBindDomain(t *testing.T) {
	state := domain.EmptyState()
	state.Certificates = []domain.Object{{"id": "cert-one", "issuer": "acme", "challengeType": "http-01", "signingPluginInstanceId": "plugin-one", "domains": []string{"app.example.test"}}}
	if _, err := normalizeDomainAsset("domains", domain.Object{"name": "app.example.test", "certificateId": "cert-one"}, state, nil); err != nil {
		t.Fatal(err)
	}
	state.Certificates[0]["signingReleasedAt"] = "2026-01-01T00:00:00Z"
	if _, err := normalizeDomainAsset("domains", domain.Object{"name": "app.example.test", "certificateId": "cert-one"}, state, nil); err == nil {
		t.Fatal("已释放证书不能建立新的业务引用")
	}
}
