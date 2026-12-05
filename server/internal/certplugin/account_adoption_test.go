package certplugin

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"golang.org/x/crypto/acme"
)

type accountNoNetwork struct{ calls atomic.Int32 }

func (n *accountNoNetwork) RoundTrip(*http.Request) (*http.Response, error) {
	n.calls.Add(1)
	return nil, acme.ErrAccountAlreadyExists
}

func TestLegacyAccountAdoptionPreservesIdentityWithoutRegistration(t *testing.T) {
	for _, kind := range []string{"ec", "rsa"} {
		t.Run(kind, func(t *testing.T) {
			var private []byte
			if kind == "ec" {
				key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
				private, _ = x509.MarshalECPrivateKey(key)
			} else {
				key, _ := rsa.GenerateKey(rand.Reader, 2048)
				private = x509.MarshalPKCS1PrivateKey(key)
			}
			config := testConfig()
			config.Provider = "letsencrypt"
			config.DirectoryURL = LetsEncryptDirectory
			config.Email = ""
			root := t.TempDir()
			m, err := New(root, config, &fakeBinder{})
			if err != nil {
				t.Fatal(err)
			}
			input := AccountAdoption{HandoverID: "handover-one", DirectoryURL: LetsEncryptDirectory, URI: "https://acme-v02.api.letsencrypt.org/acme/acct/123", PrivateKey: private}
			path := filepath.Join(accountRoot(root, config.DirectoryURL), "adopted-account.json")
			if _, err = m.prepareAccountAdoption(input, false); err != nil {
				t.Fatal(err)
			}
			if _, err = os.Stat(path); !os.IsNotExist(err) {
				t.Fatal("只读预检保存了账户")
			}
			network := &accountNoNetwork{}
			m.client.HTTPClient = &http.Client{Transport: network}
			first, err := m.AdoptAccount(input)
			if err != nil {
				t.Fatal(err)
			}
			if m.client.KID != acme.KeyID(input.URI) {
				t.Fatal("未继承原账户URI")
			}
			if err = m.registerAccount(t.Context()); err != nil || network.calls.Load() != 0 {
				t.Fatal("接管重新注册了账户", err)
			}
			again, err := m.AdoptAccount(input)
			if err != nil || again["fingerprint"] != first["fingerprint"] {
				t.Fatal("接管重试非幂等", err)
			}
			bad := input
			bad.URI = "https://acme-v02.api.letsencrypt.org/acme/acct/456"
			if _, err = m.AdoptAccount(bad); err == nil {
				t.Fatal("覆盖了另一个原账户")
			}
			if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0600 {
				t.Fatal("账户材料权限不受限", err)
			}
			m.Close()
			m, err = New(root, config, &fakeBinder{})
			if err != nil {
				t.Fatal(err)
			}
			defer m.Close()
			m.client.HTTPClient = &http.Client{Transport: network}
			if m.client.KID != acme.KeyID(input.URI) {
				t.Fatal("重启丢失账户URI")
			}
			if err = m.registerAccount(t.Context()); err != nil || network.calls.Load() != 0 {
				t.Fatal("重启触发账户注册", err)
			}
			bad = input
			bad.DirectoryURL = LetsEncryptStagingDirectory
			if _, err = m.AdoptAccount(bad); err == nil {
				t.Fatal("跨CA目录复用账户")
			}
			bad = input
			bad.URI = "https://other.example.test/acme/acct/123"
			if _, err = m.AdoptAccount(bad); err == nil {
				t.Fatal("跨CA主机复用账户")
			}
		})
	}
}
