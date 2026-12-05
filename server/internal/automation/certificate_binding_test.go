package automation

import (
	"bytes"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestCertificateBindingMCPGuideScopeRetryAndRevoke(t *testing.T) {
	s := testService(t)
	if err := s.runtime.Store.MutateState(t.Context(), func(state *domain.State) error {
		state.Domains = []domain.Object{{"id": "domain-example", "name": "site.example.test"}}
		state.Certificates = []domain.Object{{"id": "cert-example", "name": "示例证书", "issuer": "lets_encrypt", "challengeType": "http-01", "domains": []string{"site.example.test"}, "status": "valid", "expiresAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339)}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	client, token, err := s.grants.Add("证书绑定", []Permission{{"domain_certificate_bind", []string{"domain-example"}, ModeGuide}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	call := Call{"domain_certificate_bind", map[string]string{"target": "domain-example", "certificate": "cert-example", "expectedCertificate": ""}}
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("仅引导执行了绑定", code)
	}
	completeReadOnlyGuide(t, s, token, call.Name, "domain-example", map[string]string{"certificate": "cert-example"})
	state, _ := s.runtime.Store.LoadState(t.Context())
	if domain.StringValue(state.Domains[0]["certificateId"]) != "" {
		t.Fatal("引导写入绑定")
	}
	if _, err = s.grants.Update(client.ID, client.Name, []Permission{{call.Name, []string{"domain-example"}, ModeDirect}}, []Rule{{call.Name, "domain-example"}}); err != nil {
		t.Fatal(err)
	}
	code, first := request(s, "/call", token, call)
	if code != 200 {
		t.Fatal(code, string(first))
	}
	code, again := request(s, "/call", token, call)
	if code != 200 || !bytes.Equal(first, again) {
		t.Fatal("重复绑定未回读", code, string(again))
	}
	call.Args["target"] = "domain-other"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("域名越界", code)
	}
	if code, _ := request(s, "/window/revoke", s.owner, map[string]string{"id": client.ID}); code != 200 {
		t.Fatal(code)
	}
	call.Args["target"] = "domain-example"
	if code, _ := request(s, "/call", token, call); code != 403 {
		t.Fatal("撤销后仍可写", code)
	}
}
