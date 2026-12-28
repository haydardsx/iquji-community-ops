package application

import (
	"context"
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestJenkinsAccessRequiresAvailableLocalGatewayInstance(t *testing.T) {
	r, _, _ := newTaskTestRuntime(t)
	for _, test := range []struct {
		name, code string
		mutate     func(*domain.State)
	}{
		{"仅发现组件", "GATEWAY_NOT_INSTALLED", func(s *domain.State) { s.PluginInstances = nil; serverRuntimeMetrics(s.Servers[0])["traefik"] = true }},
		{"实例停止", "GATEWAY_INSTANCE_UNAVAILABLE", func(s *domain.State) { s.PluginInstances[0]["status"] = "stopped" }},
		{"实例不健康", "GATEWAY_INSTANCE_UNAVAILABLE", func(s *domain.State) { s.PluginInstances[0]["health"] = domain.Object{"status": "unhealthy"} }},
		{"连接失效", "GATEWAY_INSTANCE_UNAVAILABLE", func(s *domain.State) { serverRuntimeMetrics(s.Servers[0])["ssh"] = false }},
		{"共享环境未核验", "GATEWAY_INSTANCE_UNAVAILABLE", func(s *domain.State) { serverRuntimeMetrics(s.Servers[0])["docker"] = false }},
		{"socket不属于实例", "GATEWAY_NOT_INSTALLED", func(s *domain.State) { s.Servers[0]["tinyslbSocket"] = "/opt/other/plugin.sock" }},
		{"预留驱动", "GATEWAY_CAPABILITY_NOT_IMPLEMENTED", func(s *domain.State) { s.PluginInstances[0]["config"] = domain.Object{"driver": "nginx"} }},
	} {
		t.Run(test.name, func(t *testing.T) {
			state := domain.State{}
			_ = seedJenkinsAccessTest(&state)
			test.mutate(&state)
			if _, err := r.jenkinsAccessBinding(state, "build_demo", "domain_demo", "build_demo"); err == nil || err.Error() != test.code {
				t.Fatalf("应拒绝入口创建：%v", err)
			}
		})
	}
	state := domain.State{}
	_ = seedJenkinsAccessTest(&state)
	if _, err := r.jenkinsAccessBinding(state, "build_demo", "domain_demo", "gateway_demo"); err == nil || err.Error() != "JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED" {
		t.Fatal("新入口不能绑定其他服务器", err)
	}
	// Driver 自身检查实际转发能力，部署入口不再依赖 Traefik 布尔指标。
	delete(serverRuntimeMetrics(state.Servers[0]), "traefik")
	serverRuntimeMetrics(state.Servers[0])["swarm"] = false
	serverRuntimeMetrics(state.Servers[0])["swarmVerificationStatus"] = "unknown"
	binding, err := r.jenkinsAccessBinding(state, "build_demo", "domain_demo", "build_demo")
	if err != nil || binding["gatewayInstanceId"] != "gateway_instance" {
		t.Fatal("未使用已登记的网关实例", err)
	}
}

func TestJenkinsAccessTaskRejectsReplacementBeforeRecovery(t *testing.T) {
	for _, missingIdentity := range []bool{false, true} {
		r, store, ctx := newTaskTestRuntime(t)
		if err := store.MutateState(ctx, seedJenkinsAccessTest); err != nil {
			t.Fatal(err)
		}
		task, err := r.CreateJenkinsAccess(ctx, "build_demo", JenkinsAccessInput{"domain_demo", "build_demo", "example-password"}, false)
		if err != nil {
			t.Fatal(err)
		}
		if missingIdentity {
			delete(task.Payload, "gatewayInstanceId")
		}
		if err := store.MutateState(ctx, func(s *domain.State) error {
			s.Servers[0]["jenkinsAccess"] = domain.Object{"retiring": domain.Object{"bindingId": "old"}}
			if !missingIdentity {
				s.PluginInstances[0]["id"] = "replacement"
				s.Servers[0]["tinyslbSocket"] = pluginRemoteRoot(s.PluginInstances[0]) + "/rpc/plugin.sock"
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		opened := false
		err = r.changeJenkinsAccessWith(ctx, task, func(context.Context, domain.State, string, domain.Object, domain.Task) (jenkinsAccessEndpoint, error) {
			opened = true
			return &jenkinsAccessTestEndpoint{}, nil
		})
		if err == nil || err.Error() != "GATEWAY_INSTANCE_CHANGED" || opened {
			t.Fatal("实例替换后执行了未授权的远端恢复或发布", err)
		}
	}
}

func TestJenkinsAccessRejectsDifferentGatewayBeforeUnbinding(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		_ = seedJenkinsAccessTest(s)
		s.Servers[0]["jenkinsAccess"] = domain.Object{"status": "active", "applied": domain.Object{"bindingId": "binding", "domainId": "domain_demo", "gatewayServerId": "build_demo", "gatewayInstanceId": "gateway_instance", "url": "https://ci.example.test:8443/"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	access, err := r.JenkinsAccess(ctx, "build_demo")
	if err != nil || access["gatewayServerId"] != "build_demo" || access["url"] != "https://ci.example.test:8443/" {
		t.Fatal("本机入口回读失败", err)
	}
	task, err := r.CreateJenkinsAccess(ctx, "build_demo", JenkinsAccessInput{}, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		objectMapFromAny(objectMapFromAny(s.Servers[0]["jenkinsAccess"])["applied"])["gatewayServerId"] = "gateway_demo"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.JenkinsAccess(ctx, "build_demo"); err == nil || err.Error() != "JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED" {
		t.Fatal("不能展示其他服务器上的入口", err)
	}
	err = r.changeJenkinsAccessWith(ctx, task, func(context.Context, domain.State, string, domain.Object, domain.Task) (jenkinsAccessEndpoint, error) {
		t.Fatal("跨机解绑不应建立连接")
		return nil, nil
	})
	if err == nil || err.Error() != "JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED" {
		t.Fatal("解绑执行前没有核对本机网关", err)
	}
}

func TestJenkinsAccessOperationScope(t *testing.T) {
	scope := operationScope(domain.State{Servers: []domain.Object{{"id": "build_demo"}}}, domain.OperationRun{Action: string(domain.TaskActionBindJenkinsAccess), TargetKind: "server", TargetID: "build_demo"})
	if scope.PluginID != "iquops-deploy" || scope.TargetID != "build_demo" || scope.Navigation != "plugins" {
		t.Fatalf("构建入口日志未归属部署插件及原服务器：%+v", scope)
	}
}

type jenkinsCapabilityProvider struct {
	gateway.GatewayProvider
	capabilities gateway.Capabilities
	statusErr    error
}

func (p jenkinsCapabilityProvider) Status(context.Context) (gateway.Status, error) {
	return gateway.Status{}, p.statusErr
}
func (p jenkinsCapabilityProvider) Capabilities() gateway.Capabilities { return p.capabilities }

func TestJenkinsGatewayRequiresLiveRoutingCapabilities(t *testing.T) {
	available := gateway.Capabilities{Routes: true, AtomicBatch: true, Certificates: true, Health: true}
	if err := checkJenkinsGateway(context.Background(), jenkinsCapabilityProvider{capabilities: available}); err != nil {
		t.Fatal(err)
	}
	if err := checkJenkinsGateway(context.Background(), jenkinsCapabilityProvider{capabilities: available, statusErr: errors.New("离线")}); err == nil || err.Error() != "GATEWAY_INSTANCE_UNAVAILABLE" {
		t.Fatal("离线网关通过执行前检查", err)
	}
	available.AtomicBatch = false
	if err := checkJenkinsGateway(context.Background(), jenkinsCapabilityProvider{capabilities: available}); !errors.Is(err, gateway.ErrUnsupported) {
		t.Fatal("缺少原子替换能力的网关通过检查", err)
	}
}
