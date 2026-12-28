package application

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type routeTestExecutor struct {
	fail                    bool
	applyCalls, removeCalls int
	beforeApply             func()
}

func (f *routeTestExecutor) Apply(_ context.Context, input RouteRuntimeInput) (domain.Object, error) {
	f.applyCalls++
	if f.beforeApply != nil {
		f.beforeApply()
	}
	if f.fail {
		return nil, errors.New("ROUTE_REVISION_NOT_LOADED")
	}
	return routeRuntimeSnapshot(input), nil
}
func (f *routeTestExecutor) Remove(_ context.Context, input RouteRuntimeInput) (domain.Object, error) {
	f.removeCalls++
	if f.fail {
		return nil, errors.New("ROUTE_REVOCATION_NOT_VERIFIED")
	}
	return routeRuntimeSnapshot(input), nil
}

func TestStaleRouteCleanupRemovesOnlyFilesDerivedFromTheRouteID(t *testing.T) {
	command := staleRouteCleanupCommand("route_demo_1")
	path, staged, backup := routeRemotePaths("route_demo_1")
	for _, expected := range []string{shellQuote(path), shellQuote(staged), shellQuote(backup)} {
		if !strings.Contains(command, expected) {
			t.Fatal("过期路由清理缺少当前路由的文件")
		}
	}
	if strings.Contains(command, " -r ") || strings.Contains(command, "*") || strings.Contains(command, "..") || strings.Contains(command, ";") {
		t.Fatal("过期路由清理命令扩大了文件范围")
	}
}

func TestTraefikRouteUsesBoundServicesAndControlledRules(t *testing.T) {
	input := RouteRuntimeInput{Route: domain.Object{"id": "route/../unsafe"}, Revision: "revision-123", HTTPSPort: 8443, Domains: []domain.Object{{"name": "app.example.test", "tls": true}}, Rules: []domain.Object{{"path": "/api", "pathHandling": "rewrite", "rewriteTargetPath": "/health"}}}
	data, err := buildTraefikRoute(input, []domain.Object{{"name": "app-web", "port": 8080, "weight": 2}})
	if err != nil {
		t.Fatal(err)
	}
	var document domain.Object
	if err := json.Unmarshal(data, &document); err != nil {
		t.Fatal(err)
	}
	text := string(data)
	for _, expected := range []string{"http://app-web:8080", "iquops-le", "X-IQuOps-Route", "revision-123", "replacePath"} {
		if !strings.Contains(text, expected) {
			t.Fatalf("生成配置缺少 %s", expected)
		}
	}
	if urls := appliedRouteURLs(input); len(urls) != 1 || urls[0] != "https://app.example.test:8443/api" {
		t.Fatalf("成功访问地址遗漏真实端口：%v", urls)
	}
	path, staged, backup := routeRemotePaths("route/../unsafe")
	if strings.Contains(path+staged+backup, "..") || strings.Contains(path, "unsafe") {
		t.Fatal("外部ID参与了远端路径拼接")
	}
}

func TestDomainAssetsRequireManagedCertificateBindings(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "gateway"}}
	state.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"gateway"}}}
	state.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
	certificate, err := normalizeDomainAsset("certificates", domain.Object{"name": "证书", "issuer": "lets_encrypt", "challengeType": "http-01", "domains": []string{"app.example.test"}, "resolverId": "resolver"}, state, nil)
	if err != nil || certificate["status"] != "pending" {
		t.Fatalf("保存资产冒充签发：%v", err)
	}
	certificate["id"] = "certificate"
	state.Certificates = []domain.Object{certificate}
	asset := domain.Object{"id": "domain", "name": "app.example.test", "certificateId": "certificate"}
	if _, err := routeDomainSnapshot(state, asset, "other-gateway"); err == nil {
		t.Fatal("HTTPS 允许了未绑定网关")
	}
	if _, err := routeDomainSnapshot(state, asset, "gateway"); err != nil {
		t.Fatal(err)
	}
	if _, err := normalizeDomainAsset("certificates", domain.Object{"name": "上传", "issuer": "manual_upload"}, state, nil); err == nil {
		t.Fatal("重新启用了手工证书上传")
	}
}
