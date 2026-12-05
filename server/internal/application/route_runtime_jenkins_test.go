package application

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

type jenkinsGatewayTestDriver struct{}

func (jenkinsGatewayTestDriver) Apply(context.Context, gateway.Snapshot) error { return nil }
func (jenkinsGatewayTestDriver) Capabilities() gateway.Capabilities {
	return gateway.Capabilities{Driver: "test", Routes: true, AtomicBatch: true}
}
func (jenkinsGatewayTestDriver) BindCertificate(context.Context, gateway.CertificateBinding) (gateway.CertificateStatus, error) {
	return gateway.CertificateStatus{}, gateway.ErrUnsupported
}

func TestJenkinsGatewayRebindRollbackAndRetirement(t *testing.T) {
	ctx := context.Background()
	provider, err := gateway.Open(ctx, t.TempDir(), jenkinsGatewayTestDriver{})
	if err != nil {
		t.Fatal(err)
	}
	defer provider.Close()
	makeBinding := func(id string) (*jenkinsAccessRemote, gateway.RouteSpec) {
		j := &jenkinsAccessRemote{route: RouteRuntimeInput{ApplicationID: "jenkins:build_demo", Route: domain.Object{"id": id}, Revision: id}, binding: domain.Object{}, restoreGateway: true}
		j.persistGateway = func(_ context.Context, previous domain.Object) error { return nil }
		// 使用跳转测试真实批次归属和 CAS，不依赖后端健康探测时钟。
		spec := gateway.RouteSpec{ApplicationID: j.route.ApplicationID, ID: id, Revision: id, Domains: []gateway.Domain{{Name: "jenkins.example.com", TLS: true}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}}, Redirect: &gateway.Redirect{Scheme: "https", TargetHost: "login.example.com"}}
		return j, spec
	}
	old, oldSpec := makeBinding("old")
	if err := replaceJenkinsGateway(ctx, provider, old, oldSpec); err != nil {
		t.Fatal(err)
	}
	old.restoreGateway = false
	candidate, nextSpec := makeBinding("new")
	if err := replaceJenkinsGateway(ctx, provider, candidate, nextSpec); err != nil {
		t.Fatal("同域改绑必须原子替换而非发生归属冲突", err)
	}
	if err := removeJenkinsGatewayRoute(ctx, provider, old); err != nil {
		t.Fatal(err)
	}
	state, _ := provider.Status(ctx)
	if _, ok := providerRoute(state, nextSpec.ApplicationID, "new"); !ok {
		t.Fatal("旧绑定清理误删新入口")
	}
	// 重建远端操作对象，只靠持久化的候选绑定恢复。
	restarted := &jenkinsAccessRemote{route: candidate.route, binding: candidate.binding, restoreGateway: true}
	if err := removeJenkinsGatewayRoute(ctx, provider, restarted); err != nil {
		t.Fatal(err)
	}
	state, _ = provider.Status(ctx)
	if _, ok := providerRoute(state, oldSpec.ApplicationID, "old"); !ok || len(state.Routes) != 1 {
		t.Fatal("候选失败后未恢复唯一旧入口")
	}
	if err := replaceJenkinsGateway(ctx, provider, candidate, nextSpec); err != nil {
		t.Fatal(err)
	}
	candidate.restoreGateway = false
	if err := removeJenkinsGatewayRoute(ctx, provider, candidate); err != nil {
		t.Fatal(err)
	}
	state, _ = provider.Status(ctx)
	if len(state.Routes) != 0 {
		t.Fatal("解绑不应恢复已经退役的旧入口")
	}
}

func TestJenkinsGatewayRequiresDurableIntentAndPreservesConcurrentRoute(t *testing.T) {
	ctx := context.Background()
	provider, err := gateway.Open(ctx, t.TempDir(), jenkinsGatewayTestDriver{})
	if err != nil {
		t.Fatal(err)
	}
	defer provider.Close()
	j := &jenkinsAccessRemote{binding: domain.Object{}}
	j.persistGateway = func(context.Context, domain.Object) error { return errors.New("保存失败") }
	spec := gateway.RouteSpec{ApplicationID: "jenkins:build", ID: "binding", Revision: "new", Domains: []gateway.Domain{{Name: "jenkins.example.com"}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}}, Redirect: &gateway.Redirect{Scheme: "https", TargetHost: "login.example.com"}}
	if err := replaceJenkinsGateway(ctx, provider, j, spec); err == nil || err.Error() != "保存失败" {
		t.Fatal(err)
	}
	state, _ := provider.Status(ctx)
	if len(state.Routes) != 0 {
		t.Fatal("持久化失败仍修改远端入口")
	}
	j.binding["gatewayPrevious"] = domain.Object{"revision": "", "routes": []gateway.RouteSpec{}}
	other := spec
	other.ID, other.Revision = "concurrent", "concurrent"
	if _, err := provider.SyncRoute(ctx, other); err != nil {
		t.Fatal(err)
	}
	if err := replaceJenkinsGateway(ctx, provider, j, spec); err == nil || err.Error() != "GATEWAY_REVISION_CONFLICT" {
		t.Fatal("恢复必须沿用冻结的旧修订", err)
	}
}

func TestJenkinsLegacyOwnershipRequiresExactBinding(t *testing.T) {
	input := RouteRuntimeInput{Route: domain.Object{"id": "jenkins-binding", "priority": 1001}, Revision: "revision", Domains: []domain.Object{{"name": "jenkins.example.com"}}}
	mark := deploymentRouteMarker(input.Route)
	config := fmt.Sprintf(`{"http":{"middlewares":{"iquops-%s":{"headers":{"customResponseHeaders":{"X-IQuOps-Route":"%s:revision"}}}}}}`, mark, mark)
	if !ownsJenkinsLegacy(string(config), input) {
		t.Fatal("无法识别既有 Jenkins 独立文件")
	}
	input.Revision = "unexpected"
	if ownsJenkinsLegacy(string(config), input) {
		t.Fatal("接管接受了不属于该绑定的修订")
	}
}
