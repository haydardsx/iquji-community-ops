package application

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func gatewayDraftFixture(t *testing.T) (*Runtime, domain.GatewayRouteInput) {
	t.Helper()
	r, store, ctx := newTaskTestRuntime(t)
	err := store.MutateState(ctx, func(s *domain.State) error {
		instance := domain.Object{"id": "gateway_one", "serverId": "server_a", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "config": domain.Object{"driver": "traefik"}}
		s.PluginInstances = []domain.Object{instance}
		s.Servers = []domain.Object{{"id": "server_a", "tinyslbSocket": pluginRemoteRoot(instance) + "/rpc/plugin.sock", "health": domain.Object{"metrics": domain.Object{"ssh": true, "docker": true}}}, {"id": "server_b"}}
		s.ApplicationAssets = []domain.Object{{"id": "app_one", "name": "订单服务"}}
		s.Domains = []domain.Object{{"id": "domain_one", "name": "orders.example.test", "serverIds": []string{"server_a", "server_b"}}, {"id": "unbound", "name": "api.example.test", "serverIds": []string{"server_b"}}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return r, domain.GatewayRouteInput{ApplicationID: "app_one", ApplicationName: "忽略输入名称", DomainIDs: []string{"domain_one"}, Rules: []domain.GatewayRouteRule{{Path: "/api", PathHandling: "strip_prefix"}}, Upstreams: []domain.GatewayUpstream{
		{ID: "blue", Name: "蓝", Protocol: "http", Address: "192.0.2.2", Port: 8080, Weight: 3},
		{ID: "green", Name: "绿", Protocol: "https", Address: "app.example.test", Port: 8443, Weight: 1},
	}}
}

func TestGatewayRouteLifecycleWithoutDeployment(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx := t.Context()
	route, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil || route.Status != "draft" || route.ApplicationName != "订单服务" {
		t.Fatalf("保存失败 %v %#v", err, route)
	}
	checkState := func() domain.State {
		s, err := r.Store.LoadState(ctx)
		if err != nil || len(s.Applications)+len(s.ApplicationDeploymentConfigs) != 0 || !slices.Equal(objectStringSlice(s.Domains[0]["serverIds"]), []string{"server_a", "server_b"}) {
			t.Fatal("写入越过网关边界", err)
		}
		return s
	}
	s := checkState()
	if len(s.Tasks) > 0 || len(s.GatewayRoutes) != 1 || len(blockingReferences(s, "application", "app_one")) == 0 || len(blockingReferences(s, "domain", "domain_one")) == 0 {
		t.Fatal("草稿未正确保存资产引用")
	}
	other, err := r.GatewayRoutes(ctx, "server_b")
	if err != nil || len(other["items"].([]domain.GatewayRoute)) != 0 {
		t.Fatal("跨服务器返回入口", err)
	}
	if _, err = r.CreateGatewayRouteOperation(ctx, "server_b", route.ID, true); err == nil {
		t.Fatal("跨服务器删除")
	}
	task, err := r.CreateGatewayRouteOperation(ctx, "server_a", route.ID, false)
	if err != nil || task.Status != "pending_confirmation" || task.Payload["applicationId"] != nil {
		t.Fatalf("入口未按应用资产独立排队 %v %#v", err, task)
	}
	if _, err = r.SaveGatewayRoute(ctx, "server_a", route.ID, input); err == nil {
		t.Fatal("确认期间允许变更")
	}
	provider := &gatewayDraftProvider{}
	if err = r.syncGatewayRoute(ctx, provider, route, task, false); err != nil {
		t.Fatal(err)
	}
	spec := provider.current
	if spec.ApplicationID != "gateway:app_one" || len(spec.Sources) != 0 || len(spec.Targets) != 2 || spec.Targets[0].Weight != 3 || spec.Targets[1].Scheme != "https" || spec.Rules[0].PathHandling != "strip_prefix" || spec.Domains[0].Name != "orders.example.test" {
		t.Fatalf("转发规则错误 %#v", spec)
	}
	s = checkState()
	if s.GatewayRoutes[0].Pending.Revision != spec.Revision || !domainAssetHasActiveRoute(s, "domains", "domain_one") {
		t.Fatal("发布期间未保留远端修订")
	}
	provider.current.Revision = "outside"
	if err = r.syncGatewayRoute(ctx, provider, s.GatewayRoutes[0], task, true); err == nil {
		t.Fatal("撤销了未知修订")
	}
	provider.current = spec
	if err = r.syncGatewayRoute(ctx, provider, s.GatewayRoutes[0], task, true); err != nil || provider.current.ID != "" {
		t.Fatal("未撤销应用入口", err)
	}
}

func TestGatewayRouteRejectInvalidOrDetachedTargets(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx := t.Context()
	for _, mutate := range []func(*domain.GatewayRouteInput){
		func(d *domain.GatewayRouteInput) { d.ApplicationID = "missing" },
		func(d *domain.GatewayRouteInput) { d.DomainIDs = []string{"unbound"} },
		func(d *domain.GatewayRouteInput) { d.Rules = append(d.Rules, d.Rules[0]) },
		func(d *domain.GatewayRouteInput) { d.Rules[0].Path = "/.well-known/acme-challenge/token" },
		func(d *domain.GatewayRouteInput) { d.Upstreams[0].Address = "https://user@example.test" },
		func(d *domain.GatewayRouteInput) { d.Upstreams[0].ID = "green" },
		func(d *domain.GatewayRouteInput) { d.Upstreams[0].Weight = 1001 },
	} {
		next := input
		next.Rules = slices.Clone(input.Rules)
		next.Upstreams = slices.Clone(input.Upstreams)
		mutate(&next)
		if _, err := r.SaveGatewayRoute(ctx, "server_a", "", next); err == nil {
			t.Fatal("接受无效配置")
		}
	}
	draft, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error { s.Domains[0]["serverIds"] = []string{"server_b"}; return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err = r.CreateGatewayRouteOperation(ctx, "server_a", draft.ID, false); err == nil {
		t.Fatal("域名解除关联后仍可发布")
	}
	task, err := r.CreateGatewayRouteOperation(ctx, "server_a", draft.ID, true)
	if err != nil || task.Status != "pending_confirmation" {
		t.Fatal("移除草稿须确认", err)
	}
	if _, err = r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = r.RunWorkerOnce(ctx); err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil || len(state.GatewayRoutes) > 0 || len(blockingReferences(state, "application", "app_one")) > 0 {
		t.Fatal("移除草稿未释放引用", err)
	}
}

func TestGatewayRoutePublishMultipleRules(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	input.Rules = append(input.Rules, domain.GatewayRouteRule{Path: "/assets", PathHandling: "preserve"})
	for i := range input.Upstreams {
		backend := httptest.NewServer(nil)
		t.Cleanup(backend.Close)
		addr := backend.Listener.Addr().(*net.TCPAddr)
		input.Upstreams[i].Address, input.Upstreams[i].Port = addr.IP.String(), addr.Port
		input.Upstreams[i].Protocol = "http"
	}
	route, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil || len(state.GatewayRoutes) != 1 || !slices.Equal(state.GatewayRoutes[0].Rules, input.Rules) {
		t.Fatal("保存入口时丢失路径规则", err)
	}
	task, err := r.CreateGatewayRouteOperation(ctx, "server_a", route.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	// 使用本地 TCP 探测和完整的配置写入流程，仅跳过对外部 Traefik 进程的请求。
	driver := &gateway.TraefikDriver{
		DynamicDir: t.TempDir(), ChallengeURL: "http://127.0.0.1:8081",
		Verify: func(context.Context, gateway.Snapshot) error { return nil },
	}
	engine, err := gateway.Open(ctx, t.TempDir(), driver)
	if err != nil {
		t.Fatal(err)
	}
	defer engine.Close()
	if err = r.syncGatewayRoute(ctx, engine, state.GatewayRoutes[0], task, false); err != nil {
		t.Fatal(err)
	}
	config, err := os.ReadFile(filepath.Join(driver.DynamicDir, "iquops-tinyslb.yml"))
	if err != nil {
		t.Fatal(err)
	}
	var result struct {
		HTTP struct {
			Routers map[string]struct {
				Rule        string
				Middlewares []string
				Service     string
			}
			Services map[string]struct {
				Weighted struct{ Services []struct{ Weight int } }
			}
			Middlewares map[string]struct {
				StripPrefix struct{ Prefixes []string }
			}
		}
	}
	if err = json.Unmarshal(config, &result); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, router := range result.HTTP.Routers {
		if !strings.HasPrefix(router.Rule, `Host("orders.example.test")`) {
			continue
		}
		var weights []int
		for _, service := range result.HTTP.Services[router.Service].Weighted.Services {
			weights = append(weights, service.Weight)
		}
		slices.Sort(weights)
		if !slices.Equal(weights, []int{1, 3}) {
			t.Fatal("路径规则缺少按权重分流的目标", router.Rule, weights)
		}
		var prefixes []string
		for _, name := range router.Middlewares {
			prefixes = append(prefixes, result.HTTP.Middlewares[name].StripPrefix.Prefixes...)
		}
		switch {
		case strings.Contains(router.Rule, `PathPrefix("/api")`) && slices.Equal(prefixes, []string{"/api"}):
			seen["/api"] = true
		case strings.Contains(router.Rule, `PathPrefix("/assets")`) && len(prefixes) == 0:
			seen["/assets"] = true
		default:
			t.Fatal("路径处理方式有误", router.Rule, prefixes)
		}
	}
	if len(seen) != 2 {
		t.Fatal("发布入口时丢失路径规则", seen)
	}
}

func TestGatewayRouteRechecksBindingBeforePublish(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx := t.Context()
	route, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil {
		t.Fatal(err)
	}
	task, err := r.CreateGatewayRouteOperation(ctx, "server_a", route.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error {
		s.Domains[0]["name"] = "changed.example.test"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	provider := &gatewayDraftProvider{}
	if err = r.syncGatewayRoute(ctx, provider, route, task, false); err == nil || err.Error() != "GATEWAY_REVISION_CONFLICT" || provider.current.ID != "" {
		t.Fatal("发布了确认后变更的域名", err)
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances[0]["id"] = "replacement"
		s.Servers[0]["tinyslbSocket"] = pluginRemoteRoot(s.PluginInstances[0]) + "/rpc/plugin.sock"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.executeGatewayRoute(ctx, task); err == nil || err.Error() != "GATEWAY_INSTANCE_CHANGED" {
		t.Fatal("发布任务继续使用替换后的网关实例", err)
	}
}

type gatewayDraftProvider struct {
	gateway.GatewayProvider
	current gateway.RouteSpec
}

func (p *gatewayDraftProvider) Status(context.Context) (gateway.Status, error) {
	return gateway.Status{Routes: map[string]gateway.RouteSpec{"current": p.current}}, nil
}
func (p *gatewayDraftProvider) SyncRoute(_ context.Context, spec gateway.RouteSpec) (gateway.AppliedRevision, error) {
	if spec.ExpectedRevision != p.current.Revision {
		return gateway.AppliedRevision{}, errors.New("修订不匹配")
	}
	p.current = spec
	return gateway.AppliedRevision{ApplicationID: spec.ApplicationID, Revision: spec.Revision}, nil
}
func (p *gatewayDraftProvider) RemoveRoute(_ context.Context, key gateway.RouteKey, revision string) (gateway.AppliedRevision, error) {
	if key.ApplicationID != p.current.ApplicationID || key.ID != p.current.ID || revision != p.current.Revision {
		return gateway.AppliedRevision{}, errors.New("撤销对象不匹配")
	}
	p.current = gateway.RouteSpec{}
	return gateway.AppliedRevision{}, nil
}
