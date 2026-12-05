package certplugin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCertificateRelayPinsBothIdentitiesAndLimitsDomains(t *testing.T) {
	owner, err := NewRelay(t.TempDir(), nil)
	if err != nil {
		t.Fatal(err)
	}
	peerRoot := t.TempDir()
	peer, err := NewRelay(peerRoot, nil)
	if err != nil {
		t.Fatal(err)
	}
	grant := RelayGrant{OwnerID: "owner-one", CertificateID: "cert-one", CertificatePEM: owner.identity.CertificatePEM, Domains: []string{"app.example.test"}}
	if err = peer.Grant(grant); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewUnstartedServer(peer.Handler())
	server.TLS = peer.TLSConfig()
	server.StartTLS()
	defer server.Close()
	target := Gateway{RelayAddress: strings.TrimPrefix(server.URL, "https://"), RelayCertificatePEM: peer.identity.CertificatePEM}
	input := relayCall{CertificateID: "cert-one", Domain: "app.example.test", Token: "token", Value: "token.content"}
	if err = owner.Call(context.Background(), target, "/challenge", input); err != nil {
		t.Fatal(err)
	}
	if body, ok := peer.Challenge(input.Domain, input.Token); !ok || body != input.Value {
		t.Fatal("授权入口未同步挑战")
	}
	wrong := input
	wrong.Domain = "other.example.test"
	if err = owner.Call(context.Background(), target, "/challenge", wrong); err == nil {
		t.Fatal("其他域名的挑战被接受")
	}
	wrong.CertificateID = "cert-two"
	if err = owner.Call(context.Background(), target, "/challenge", wrong); err == nil {
		t.Fatal("其他证书的挑战被接受")
	}
	outsider, err := NewRelay(t.TempDir(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = outsider.Call(context.Background(), target, "/challenge", input); err == nil {
		t.Fatal("未授权客户端身份被接受")
	}
	wrongTarget := target
	wrongTarget.RelayCertificatePEM = outsider.identity.CertificatePEM
	if err = owner.Call(context.Background(), wrongTarget, "/challenge", input); err == nil {
		t.Fatal("伪造入口身份被接受")
	}
	if err = owner.Call(context.Background(), target, "/rpc", input); err == nil {
		t.Fatal("relay不能代理管理动作")
	}
	restarted, err := NewRelay(peerRoot, nil)
	if err != nil || restarted.grants[grant.CertificateID].OwnerID != grant.OwnerID {
		t.Fatal("重启丢失授权", err)
	}
	if err = peer.Revoke("another-owner", grant.CertificateID); err == nil {
		t.Fatal("错误负责人可撤销授权")
	}
	if err = peer.Revoke(grant.OwnerID, grant.CertificateID); err != nil {
		t.Fatal(err)
	}
	if _, ok := peer.Challenge(input.Domain, input.Token); ok {
		t.Fatal("撤销未清理挑战")
	}
	if err = owner.Call(context.Background(), target, "/challenge", input); err == nil {
		t.Fatal("授权撤销后仍可操作")
	}
}

func TestRelayChallengeIsServedWithoutManagementOnHTTPPort(t *testing.T) {
	d, err := NewDaemon(context.Background(), t.TempDir(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	d.relay.challenges["app.example.test/token"] = relayChallenge{Value: "expected", Expires: time.Now().Add(time.Minute)}
	request := httptest.NewRequest(http.MethodGet, ChallengePrefix+"token?preserved=1", nil)
	request.Host = "app.example.test:80"
	response := httptest.NewRecorder()
	d.ChallengeHandler().ServeHTTP(response, request)
	if response.Code != 200 || response.Body.String() != "expected" {
		t.Fatal(response.Body.String())
	}
	response = httptest.NewRecorder()
	d.ChallengeHandler().ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/bind", strings.NewReader(`{}`)))
	if response.Code == 200 {
		t.Fatal("HTTP challenge端口暴露管理")
	}
}

func TestReleasedCertificateStaysStoppedAcrossRestart(t *testing.T) {
	root := t.TempDir()
	m, err := New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = m.Request(testRequest()); err != nil {
		t.Fatal(err)
	}
	if _, err = m.Release(context.Background(), "other", testRequest().ID); err == nil {
		t.Fatal("错误负责人可释放")
	}
	status, err := m.Release(context.Background(), testRequest().OwnerID, testRequest().ID)
	if err != nil || status.State != "released" {
		t.Fatal(status, err)
	}
	m.Close()
	m, err = New(root, testConfig(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err = m.Request(testRequest()); err == nil || err.Error() != "CERTIFICATE_OWNER_RELEASED" {
		t.Fatal("重试复活已释放声明", err)
	}
	if _, err = m.Ensure(context.Background(), testRequest()); err == nil || err.Error() != "CERTIFICATE_OWNER_RELEASED" {
		t.Fatal("重启复活已释放声明", err)
	}
}

func TestRelayGrantPreventsCompetingLocalOwner(t *testing.T) {
	d, err := NewDaemon(context.Background(), t.TempDir(), &fakeBinder{})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = d.configure(testConfig()); err != nil {
		t.Fatal(err)
	}
	owner, err := NewRelay(t.TempDir(), nil)
	if err != nil {
		t.Fatal(err)
	}
	grant := RelayGrant{OwnerID: "owner-other", CertificateID: "cert-other", CertificatePEM: owner.identity.CertificatePEM, Domains: []string{"app.example.test"}}
	if err = d.relay.Grant(grant); err != nil {
		t.Fatal(err)
	}
	if _, err = d.manager.Request(testRequest()); err == nil || err.Error() != "CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER" {
		t.Fatal("远端负责人授权期间启动本地续期", err)
	}
	if err = d.relay.Revoke(grant.OwnerID, grant.CertificateID); err != nil {
		t.Fatal(err)
	}
	if _, err = d.manager.Request(testRequest()); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(grant)
	if _, err = d.invoke(context.Background(), "certificate.relay_grant", raw); err == nil || err.Error() != "CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER" {
		t.Fatal("已有本地负责人时允许relay覆盖", err)
	}
}
