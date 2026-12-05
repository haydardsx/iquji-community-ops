package gateway

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func upgradeAndBackend() (RouteSpec, RouteSpec) {
	backend := testRoute("application", "app", "app-v1")
	backend.Domains[0].TLS = true
	redirect := RouteSpec{ApplicationID: "domain:app", ID: "upgrade", Revision: "redirect-v1", Domains: backend.Domains, Rules: []PathRule{{Path: "/", PathHandling: "preserve"}}, Redirect: &Redirect{Scheme: "https", TargetHost: "app.example.com", Permanent: true}}
	return redirect, backend
}

func TestDomainUpgradeCoexistsWithoutRelaxingBusinessOwnership(t *testing.T) {
	engine, _ := newTestEngine(t)
	redirect, backend := upgradeAndBackend()
	ctx := context.Background()
	if _, err := engine.SyncRoute(ctx, redirect); err != nil {
		t.Fatal(err)
	}
	if _, err := engine.SyncRoute(ctx, backend); err != nil {
		t.Fatal("HTTP 升级不能阻止已有 HTTPS 应用接管", err)
	}
	for _, candidate := range []RouteSpec{backend, redirect} {
		candidate.ApplicationID, candidate.ID = "other", "other"
		if _, err := engine.SyncRoute(ctx, candidate); err == nil || err.Error() != "GATEWAY_ROUTE_CONFLICT" {
			t.Fatal("共存规则允许第二个同层所有者", err)
		}
	}
	redirect.ExpectedRevision, redirect.Revision = "redirect-v1", "redirect-v2"
	redirect.Redirect.TargetHost = "different.example.com"
	if _, err := engine.SyncRoute(ctx, redirect); err == nil || err.Error() != "GATEWAY_ROUTE_CONFLICT" {
		t.Fatal("跨域跳转覆盖了现有业务", err)
	}
	backend.ExpectedRevision, backend.Revision = "app-v1", "app-v2"
	backend.Domains[0].TLS = false
	if _, err := engine.SyncRoute(ctx, backend); err == nil || err.Error() != "GATEWAY_ROUTE_CONFLICT" {
		t.Fatal("没有 HTTPS 的业务错误地与升级共存", err)
	}
}

// 使用两个真实入口分别返回域名跳转和 HTTPS 业务修订，覆盖接管、错误修订和回滚。
func TestTraefikVerifiesUpgradeAndHTTPSBackendIndependently(t *testing.T) {
	dir := t.TempDir()
	redirect, backend := upgradeAndBackend()
	readHeader := func(key, name string) string {
		raw, err := os.ReadFile(filepath.Join(dir, "iquops-tinyslb.yml"))
		if err != nil {
			return ""
		}
		var config struct {
			HTTP struct {
				Middlewares map[string]struct {
					Headers struct{ CustomResponseHeaders map[string]string }
				}
			}
		}
		if json.Unmarshal(raw, &config) != nil {
			return ""
		}
		return config.HTTP.Middlewares[key].Headers.CustomResponseHeaders[name]
	}
	plain := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host == "tinyslb.internal.invalid" {
			w.Header().Set("X-IQuOps-Snapshot", readHeader("iquops-snapshot", "X-IQuOps-Snapshot"))
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("X-IQuOps-Route", readHeader("iquops-"+marker(routeMapKey(redirect.ApplicationID, redirect.ID))+"-revision", "X-IQuOps-Route"))
		w.Header().Set("Location", "https://app.example.com"+r.URL.RequestURI())
		w.WriteHeader(http.StatusMovedPermanently)
	}))
	defer plain.Close()
	binding, pair := certificateMaterial(t, "app.example.com")
	secure := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		actual := readHeader("iquops-"+marker(routeMapKey(backend.ApplicationID, backend.ID))+"-revision", "X-IQuOps-Route")
		if strings.HasSuffix(actual, ":app-v2") {
			actual = "unexpected-route:revision"
		}
		w.Header().Set("X-IQuOps-Route", actual)
		w.WriteHeader(http.StatusOK)
	}))
	secure.TLS = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}
	secure.StartTLS()
	defer secure.Close()
	driver := &TraefikDriver{DynamicDir: dir, CertificateDir: t.TempDir(), ChallengeURL: "http://cert-plugin:9180", HTTPAddress: plain.Listener.Addr().String(), HTTPSAddress: secure.Listener.Addr().String()}
	if _, err := driver.BindCertificate(context.Background(), binding); err != nil {
		t.Fatal(err)
	}
	snapshot := Snapshot{Routes: map[string]RouteSpec{routeMapKey(redirect.ApplicationID, redirect.ID): redirect}}
	if err := driver.Apply(context.Background(), snapshot); err != nil {
		t.Fatal(err)
	}
	snapshot.Routes[routeMapKey(backend.ApplicationID, backend.ID)] = backend
	if err := driver.Apply(context.Background(), snapshot); err != nil {
		t.Fatal("域名升级被误判为业务路由未加载", err)
	}
	file := filepath.Join(dir, "iquops-tinyslb.yml")
	before, _ := os.ReadFile(file)
	backend.Revision = "app-v2"
	snapshot.Routes[routeMapKey(backend.ApplicationID, backend.ID)] = backend
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	if err := driver.Apply(ctx, snapshot); err == nil || err.Error() != "GATEWAY_REVISION_NOT_LOADED" {
		t.Fatal("HTTPS 错误路由未被拒绝", err)
	}
	after, _ := os.ReadFile(file)
	if string(before) != string(after) {
		t.Fatal("接管失败未完整恢复原跳转和业务配置")
	}
}

func TestRedirectProbeRequiresPreservedLocation(t *testing.T) {
	redirect, backend := upgradeAndBackend()
	request := httptest.NewRequest(http.MethodGet, "http://app.example.com/api/a%2Fb?next=%2Fwelcome", nil)
	response := &http.Response{StatusCode: http.StatusMovedPermanently, Header: http.Header{"Location": []string{"https://app.example.com/api/a%2Fb?next=%2Fwelcome"}}}
	if !verifyRedirectResponse(redirect, redirect.Domains[0], request.URL, response) {
		t.Fatal("原路径与查询串未正确核验")
	}
	response.Header.Set("Location", "https://app.example.com/")
	if verifyRedirectResponse(redirect, redirect.Domains[0], request.URL, response) {
		t.Fatal("错误跳转目标通过核验")
	}
	backend.Domains[0].Upgrade = true
	if verifyRedirectResponse(backend, backend.Domains[0], request.URL, response) {
		t.Fatal("内置 HTTPS 升级没有核验跳转目标")
	}
}
