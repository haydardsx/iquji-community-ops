package application

import (
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestCertificateAccountEmailIsOptionalOnlyForLetsEncrypt(t *testing.T) {
	for _, provider := range []string{"letsencrypt", "letsencrypt-staging", "custom", "zerossl"} {
		input := CertificateAccountInput{Name: "旧签发账户", Config: domain.Object{"provider": provider, "termsAccepted": true, "email": "", "directoryUrl": "https://acme.example.test/directory"}}
		if provider == "letsencrypt" || provider == "letsencrypt-staging" {
			delete(input.Config, "directoryUrl")
		}
		err := validateCertificateAccountDefinition(input)
		if (provider == "letsencrypt" || provider == "letsencrypt-staging") != (err == nil) {
			t.Fatal(provider, err)
		}
	}
}

func TestHandoverReadsExistingNoEmailAccountWithoutGuessing(t *testing.T) {
	state := handoverState()
	state.PluginInstances[0]["config"].(domain.Object)["email"] = ""
	state.CertificateAccounts[0]["config"].(domain.Object)["email"] = ""
	plan, err := certificateHandoverScope(state, "gateway-one", "cert-plugin")
	if err != nil {
		t.Fatal(err)
	}
	account := domain.Object{"Email": "", "PrivateKey": []byte("fixture-only"), "Registration": domain.Object{"uri": "https://acme-v02.api.letsencrypt.org/acme/acct/123", "body": domain.Object{"status": "valid"}}}
	value := domain.Object{"old": domain.Object{"Account": account, "Certificates": []domain.Object{{"domain": domain.Object{"main": "app.example.test"}}}}}
	raw, _ := json.Marshal(value)
	result, err := decodeHandoverLegacyAccount(raw, plan, "operation-one")
	if err != nil || result["email"] != "" || result["uri"] != account["Registration"].(domain.Object)["uri"] {
		t.Fatal(result, err)
	}
	account["Email"] = "invented@example.invalid"
	raw, _ = json.Marshal(value)
	if _, err = decodeHandoverLegacyAccount(raw, plan, "operation-one"); err == nil {
		t.Fatal("未阻止邮箱变化")
	}
	account["Email"] = ""
	account["Registration"].(domain.Object)["body"] = domain.Object{"status": "deactivated"}
	raw, _ = json.Marshal(value)
	if _, err = decodeHandoverLegacyAccount(raw, plan, "operation-one"); err == nil {
		t.Fatal("导入了失效账户")
	}
}
