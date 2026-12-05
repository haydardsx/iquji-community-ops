package certplugin

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type fakeBinder struct {
	fail         string
	bound        []string
	restored     []string
	fingerprints []string
}

func (b *fakeBinder) Bind(_ context.Context, g Gateway, _ Binding) error {
	b.bound = append(b.bound, g.ID)
	if g.ID == b.fail {
		return errors.New("failed")
	}
	return nil
}
func (b *fakeBinder) Restore(_ context.Context, g Gateway, material Binding) error {
	b.fingerprints = append(b.fingerprints, material.RollbackFingerprint)
	b.restored = append(b.restored, g.ID)
	return nil
}

func testConfig() Config {
	return Config{OwnerID: "cert-owner", DirectoryURL: "https://acme.example.test/directory", TermsAccepted: true, Gateways: []Gateway{{ID: "gateway-a", Socket: "/run/gateway-a.sock", HTTPAddress: "gateway-a:80", HTTPSAddress: "gateway-a:443"}, {ID: "gateway-b", Socket: "/run/gateway-b.sock", HTTPAddress: "gateway-b:80", HTTPSAddress: "gateway-b:443"}}}
}
func testRequest() Request {
	return Request{ID: "cert-one", OwnerID: "cert-owner", Domains: []string{"app.example.test"}, GatewayIDs: []string{"gateway-a", "gateway-b"}, ChallengeType: "http-01"}
}

func testMaterial(t *testing.T, domain string) material {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), Subject: pkix.Name{CommonName: domain}, DNSNames: []string{domain}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(90 * 24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return material{CertificatePEM: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), KeyPEM: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})}
}

func TestOwnerLockAndPrivatePersistence(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = New(root, testConfig(), &fakeBinder{}); err == nil || err.Error() != "CERTIFICATE_OWNER_ALREADY_RUNNING" {
		t.Fatalf("应拒绝重复负责人：%v", err)
	}
	key, err := os.Stat(filepath.Join(accountRoot(root, testConfig().DirectoryURL), "account.pem"))
	if err != nil || key.Mode().Perm() != 0600 {
		t.Fatalf("账户文件权限不正确：%v", err)
	}
	m.Close()
	again, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
}

func TestCertificateDistributionRollbackRetainsPrevious(t *testing.T) {
	binder := &fakeBinder{fail: "gateway-b"}
	m, err := New(t.TempDir(), testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	old := testMaterial(t, "app.example.test")
	request := testRequest()
	r := &record{Request: request, Current: old, Status: Status{ID: request.ID, State: "valid"}}
	m.records[r.Request.ID] = r
	if err = m.commitBindings(context.Background(), r, testMaterial(t, "app.example.test")); err == nil {
		t.Fatal("部分绑定失败不能成功")
	}
	if string(r.Current.KeyPEM) != string(old.KeyPEM) || r.Binding || len(binder.restored) != 2 {
		t.Fatalf("未恢复旧材料或所有入口：%+v", r.Status)
	}
}

func TestCertificateMaterialValidationBeforeBinding(t *testing.T) {
	binder := &fakeBinder{}
	m, err := New(t.TempDir(), testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	r := &record{Request: testRequest()}
	m.records[r.Request.ID] = r
	if err = m.commitBindings(context.Background(), r, testMaterial(t, "other.example.test")); err == nil {
		t.Fatal("不匹配域名必须拒绝")
	}
	if len(binder.bound) != 0 {
		t.Fatal("校验失败前不得改远端入口")
	}
}

func TestChallengeHostIsolationAndNoManagement(t *testing.T) {
	m, err := New(t.TempDir(), testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	m.challenges["app.example.test/token"] = "token.thumbprint"
	for _, tc := range []struct {
		path, host string
		status     int
	}{{ChallengePrefix + "token", "app.example.test:80", 200}, {ChallengePrefix + "token", "other.example.test", 404}, {"/rpc", "app.example.test", 404}, {ChallengePrefix + "missing", "app.example.test", 404}} {
		req := httptest.NewRequest(http.MethodGet, tc.path, nil)
		req.Host = tc.host
		response := httptest.NewRecorder()
		m.ChallengeHandler().ServeHTTP(response, req)
		if response.Code != tc.status {
			t.Fatalf("%s %s: %d", tc.host, tc.path, response.Code)
		}
	}
}

func TestRPCRejectsUnknownInputsAndHidesMaterial(t *testing.T) {
	d, err := NewDaemon(context.Background(), t.TempDir(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = d.configure(testConfig()); err != nil {
		t.Fatal(err)
	}
	request := testRequest()
	d.manager.records[request.ID] = &record{Request: request, Current: testMaterial(t, "app.example.test"), Status: Status{ID: request.ID, State: "valid"}}
	call := func(body string) *httptest.ResponseRecorder {
		response := httptest.NewRecorder()
		d.RPCHandler().ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/rpc", strings.NewReader(body)))
		return response
	}
	result := call(`{"jsonrpc":"2.0","id":1,"method":"certificate.status","params":{}}`)
	if result.Code != 200 || strings.Contains(result.Body.String(), "PRIVATE KEY") || strings.Contains(result.Body.String(), "CertificatePEM") {
		t.Fatalf("状态泄露材料：%s", result.Body)
	}
	data, _ := json.Marshal(request)
	var input map[string]any
	_ = json.Unmarshal(data, &input)
	input["keyPEM"] = "untrusted"
	body, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "certificate.ensure", "params": input})
	if response := call(string(body)); !strings.Contains(response.Body.String(), "PLUGIN_INPUT_INVALID") {
		t.Fatalf("未拒绝未知字段：%s", response.Body)
	}
}

func TestRejectsUnimplementedChallengeAndOtherOwner(t *testing.T) {
	config := testConfig()
	request := testRequest()
	request.ChallengeType = "dns-01"
	if err := config.validateRequest(request); err == nil || err.Error() != "CERTIFICATE_CHALLENGE_NOT_IMPLEMENTED" {
		t.Fatal(err)
	}
	request = testRequest()
	request.OwnerID = "another-owner"
	if config.validateRequest(request) == nil {
		t.Fatal("必须拒绝其他负责人")
	}
}

func TestCertificateFirstDistributionRollbackUsesCandidateFingerprint(t *testing.T) {
	binder := &fakeBinder{fail: "gateway-b"}
	m, err := New(t.TempDir(), testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	r := &record{Request: testRequest(), Status: Status{ID: testRequest().ID}}
	m.records[r.Request.ID] = r
	if err = m.commitBindings(context.Background(), r, testMaterial(t, "app.example.test")); err == nil {
		t.Fatal("首次部分分发失败必须返回失败")
	}
	if len(binder.fingerprints) != 2 || len(binder.fingerprints[0]) != 64 || binder.fingerprints[0] != binder.fingerprints[1] || r.Binding {
		t.Fatal("首次分发回滚缺少准确候选指纹")
	}
}

func TestCertificateRestartRestoresInterruptedBinding(t *testing.T) {
	root := t.TempDir()
	binder := &fakeBinder{}
	m, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	old := testMaterial(t, "app.example.test")
	r := &record{Request: testRequest(), Current: old, Previous: old, Candidate: testMaterial(t, "app.example.test"), Binding: true, Status: Status{ID: testRequest().ID, State: "valid"}}
	m.records[r.Request.ID] = r
	if err = m.saveLocked(); err != nil {
		t.Fatal(err)
	}
	m.Close()
	next, err := New(root, testConfig(), binder)
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	loaded := next.records[r.Request.ID]
	if !loaded.Binding {
		t.Fatal("恢复丢失待回滚事实")
	}
	if err = next.restoreBindings(context.Background(), loaded); err != nil {
		t.Fatal(err)
	}
	if len(binder.restored) != 2 || loaded.Binding || string(loaded.Current.KeyPEM) != string(old.KeyPEM) {
		t.Fatal("重启未恢复所有旧入口")
	}
}

func TestCertificateReconfigureRetainsOwnerAndRequests(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err = m.Request(testRequest()); err != nil {
		t.Fatal(err)
	}
	config := testConfig()
	config.Email = "maintainer@example.test"
	if err = m.Reconfigure(config); err != nil {
		t.Fatal(err)
	}
	config.OwnerID = "other-owner"
	if err = m.Reconfigure(config); err == nil || err.Error() != "CERTIFICATE_CONFIG_OWNER_CHANGE_FORBIDDEN" {
		t.Fatalf("负责人不可经配置更新替换：%v", err)
	}
	config = testConfig()
	config.Gateways = config.Gateways[:1]
	if err = m.Reconfigure(config); err == nil {
		t.Fatal("不可移除被证书引用的网关")
	}
	content, err := os.ReadFile(filepath.Join(root, "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	var saved Config
	if json.Unmarshal(content, &saved) != nil || saved.Email != "maintainer@example.test" || saved.OwnerID != "cert-owner" {
		t.Fatal("失败配置覆盖了有效配置")
	}
}

func TestCertificateExplicitRenewalWakesImmediately(t *testing.T) {
	m, err := New(t.TempDir(), testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	request := testRequest()
	m.records[request.ID] = &record{Request: request, Status: Status{ID: request.ID, State: "valid", ExpiresAt: time.Now().Add(29 * 24 * time.Hour), NextAttempt: time.Now().Add(24 * time.Hour)}}
	status, err := m.Request(request)
	if err != nil || status.State != "renewing" || !status.NextAttempt.IsZero() {
		t.Fatalf("显式续期应立即唤醒：%+v %v", status, err)
	}
}
