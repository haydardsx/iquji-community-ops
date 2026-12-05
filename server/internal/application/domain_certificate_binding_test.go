package application

import (
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDomainCertificateBindingIsConditionalAndRequiresValidCertificate(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	err := store.MutateState(ctx, func(s *domain.State) error {
		s.Domains = []domain.Object{{"id": "domain-example", "name": "site.example.test", "parentDomainId": "parent-example"}}
		s.Certificates = []domain.Object{{"id": "cert-example", "name": "示例证书", "issuer": "lets_encrypt", "challengeType": "http-01", "domains": []string{"site.example.test"}, "status": "pending", "expiresAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339)}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.BindDomainCertificate(ctx, "domain-example", "cert-example", ""); err == nil || err.Error() != "DOMAIN_CERTIFICATE_NOT_READY" {
		t.Fatal("未签发证书不能回填", err)
	}
	if err = store.MutateState(ctx, func(s *domain.State) error { s.Certificates[0]["status"] = "valid"; return nil }); err != nil {
		t.Fatal(err)
	}
	result, err := r.BindDomainCertificate(ctx, "domain-example", "cert-example", "")
	if err != nil {
		t.Fatal(err)
	}
	if result["certificateId"] != "cert-example" || result["parentDomainId"] != "parent-example" {
		t.Fatal("关联信息被覆盖")
	}
	if _, err = r.BindDomainCertificate(ctx, "domain-example", "cert-example", ""); err != nil {
		t.Fatal("重试相同绑定应只回读", err)
	}
	if _, err = r.BindDomainCertificate(ctx, "domain-example", "cert-other", ""); err == nil || err.Error() != "DOMAIN_CERTIFICATE_BINDING_CHANGED" {
		t.Fatal("过期表单覆盖了最新绑定", err)
	}
}
