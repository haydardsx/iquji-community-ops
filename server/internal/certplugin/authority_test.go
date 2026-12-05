package certplugin

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAuthorityPresetsAndEABValidation(t *testing.T) {
	for _, tc := range []struct {
		config          Config
		directory, code string
	}{
		{Config{}, LetsEncryptDirectory, ""},
		{Config{Provider: "zerossl"}, "", "CERTIFICATE_EAB_REQUIRED"},
		{Config{Provider: "zerossl", EABEnabled: true}, ZeroSSLDirectory, ""},
		{Config{Provider: "buypass"}, "", "CERTIFICATE_CA_DISCONTINUED"},
		{Config{Provider: "letsencrypt", DirectoryURL: "https://other.example.test"}, "", "CERTIFICATE_CA_DIRECTORY_MISMATCH"},
	} {
		got, err := tc.config.Normalize()
		if tc.code != "" {
			if err == nil || err.Error() != tc.code {
				t.Fatalf("%+v %v", tc.config, err)
			}
		} else if err != nil || got.DirectoryURL != tc.directory {
			t.Fatalf("%+v %v", got, err)
		}
	}
	for _, value := range []string{"", "not+base64", "AA/", "Y Q", "YR", "YQ==="} {
		if (EABCredentials{KID: "test-kid", HMACKey: value}).Validate() == nil {
			t.Fatalf("应拒绝无效base64url: %q", value)
		}
	}
}

func TestEABRegistrationSignatureAndRequiredDirectory(t *testing.T) {
	key := []byte("test-only-eab-secret")
	secret := base64.RawURLEncoding.EncodeToString(key)
	for _, enabled := range []bool{true, false} {
		t.Run(map[bool]string{true: "验证真实JWS签名", false: "目录要求EAB"}[enabled], func(t *testing.T) {
			registered := false
			base := ""
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Replay-Nonce", "nonce-for-testing")
				w.Header().Set("Content-Type", "application/json")
				switch r.URL.Path {
				case "/directory":
					_ = json.NewEncoder(w).Encode(map[string]any{"newNonce": base + "/nonce", "newAccount": base + "/account", "newOrder": base + "/order", "meta": map[string]any{"externalAccountRequired": true}})
				case "/nonce":
					w.WriteHeader(200)
				case "/account":
					var outer struct{ Payload string }
					if json.NewDecoder(r.Body).Decode(&outer) != nil {
						t.Error("账户请求格式")
						return
					}
					payload, _ := base64.RawURLEncoding.DecodeString(outer.Payload)
					var body struct {
						ExternalAccountBinding struct{ Protected, Payload, Signature string }
					}
					if json.Unmarshal(payload, &body) != nil {
						t.Error("EAB请求格式")
						return
					}
					eab := body.ExternalAccountBinding
					protected, _ := base64.RawURLEncoding.DecodeString(eab.Protected)
					var header struct{ Alg, KID, URL string }
					_ = json.Unmarshal(protected, &header)
					mac := hmac.New(sha256.New, key)
					_, _ = mac.Write([]byte(eab.Protected + "." + eab.Payload))
					signature, _ := base64.RawURLEncoding.DecodeString(eab.Signature)
					if header.Alg != "HS256" || header.KID != "test-kid" || header.URL != base+"/account" || !hmac.Equal(mac.Sum(nil), signature) {
						t.Error("EAB绑定签名错误")
					}
					jwk, _ := base64.RawURLEncoding.DecodeString(eab.Payload)
					if !strings.Contains(string(jwk), `"kty":"EC"`) {
						t.Error("EAB必须绑定新账户公钥")
					}
					registered = true
					w.Header().Set("Location", base+"/account/1")
					w.WriteHeader(201)
					_, _ = w.Write([]byte(`{"status":"valid"}`))
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			base = server.URL
			config := testConfig()
			config.DirectoryURL = base + "/directory"
			config.EABEnabled = enabled
			if enabled {
				config.EAB = &EABCredentials{KID: "test-kid", HMACKey: secret}
			}
			m, err := New(t.TempDir(), config, &fakeBinder{})
			if err != nil {
				t.Fatal(err)
			}
			defer m.Close()
			m.client.HTTPClient = server.Client()
			err = m.registerAccount(context.Background())
			if enabled {
				if err != nil || !registered {
					t.Fatalf("EAB注册未成功: %v", err)
				}
			} else if err == nil || err.Error() != "CERTIFICATE_EAB_REQUIRED" || registered {
				t.Fatalf("未阻断缺少EAB: %v", err)
			}
		})
	}
}

func TestAuthorityAccountIsolationAndSecretPersistence(t *testing.T) {
	root := t.TempDir()
	config := testConfig()
	config.EABEnabled = true
	config.EAB = &EABCredentials{KID: "sensitive-kid", HMACKey: base64.RawURLEncoding.EncodeToString([]byte("test-only-secret"))}
	m, err := New(root, config, &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	oldKey := m.client.Key
	if err = m.Reconfigure(config); err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(filepath.Join(root, "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(content), "sensitive-kid") || strings.Contains(string(content), config.EAB.HMACKey) {
		t.Fatal("配置泄露EAB材料")
	}
	secretPath := filepath.Join(accountRoot(root, config.DirectoryURL), "eab.json")
	info, err := os.Stat(secretPath)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("秘密文件权限错误", err)
	}
	next := config
	next.DirectoryURL = "https://other.example.test/directory"
	next.EAB = nil
	if err = m.Reconfigure(next); err == nil || err.Error() != "CERTIFICATE_EAB_REQUIRED" {
		t.Fatalf("不得沿用其他CA的EAB: %v", err)
	}
	next.EABEnabled = false
	if err = m.Reconfigure(next); err != nil {
		t.Fatal(err)
	}
	if m.client.Key == oldKey {
		t.Fatal("切换CA复用了旧账户")
	}
	m.Close()
	again, err := New(root, next, &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
	config.EAB = nil
	restored, err := New(root, config, &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	if restored.config.EAB == nil || restored.config.EAB.KID != "sensitive-kid" {
		t.Fatal("重启未恢复原CA秘密")
	}
	if !errors.Is(restored.Close(), nil) {
		t.Fatal("关闭失败")
	}
}
