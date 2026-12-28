package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type fakeRuntimeResourceExecutor struct {
	installTraefikCalls   int
	uninstallTraefikCalls int

	installTraefikInput   TraefikRuntimeExecutionInput
	uninstallTraefikInput TraefikRuntimeExecutionInput

	installTraefikResult   domain.Object
	uninstallTraefikResult domain.Object

	err error
}

func (f *fakeRuntimeResourceExecutor) InstallTraefikGateway(_ context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error) {
	f.installTraefikCalls++
	f.installTraefikInput = input
	if f.err != nil {
		return nil, f.err
	}
	if f.installTraefikResult != nil {
		return f.installTraefikResult, nil
	}
	return domain.Object{"metrics": domain.Object{"ssh": true, "traefik": true, "traefikImage": input.Image}}, nil
}

func (f *fakeRuntimeResourceExecutor) UninstallTraefikGateway(_ context.Context, input TraefikRuntimeExecutionInput) (domain.Object, error) {
	f.uninstallTraefikCalls++
	f.uninstallTraefikInput = input
	if f.err != nil {
		return nil, f.err
	}
	if f.uninstallTraefikResult != nil {
		return f.uninstallTraefikResult, nil
	}
	return domain.Object{"metrics": domain.Object{"ssh": true, "traefik": false}}, nil
}

func TestLegacyTraefikActionsCannotBypassGatewayLifecycle(t *testing.T) {
	for _, action := range []string{"install_traefik_gateway", "uninstall_traefik_gateway"} {
		t.Run(action, func(t *testing.T) {
			runtime, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			fake := &fakeRuntimeResourceExecutor{}
			runtime.RuntimeResourceExecutor = fake
			if _, err := runtime.CreateTask(ctx, action, "server", "srv_gateway", "示例网关", nil); err == nil || err.Error() != "GATEWAY_DRIVER_LIFECYCLE_REQUIRED" {
				t.Fatal("旧组件接口没有阻断", err)
			}
			// 模拟旧版已经排队的任务，升级后的 Worker 必须在调用执行器前拒绝。
			task := newTask(action, "server", "srv_gateway", "示例网关", nil)
			task.Status = "queued"
			if err := store.MutateState(ctx, func(state *domain.State) error {
				appendTaskState(state, task)
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if _, err := runtime.RunWorkerOnce(ctx); err != nil {
				t.Fatal(err)
			}
			updated, err := runtime.GetTask(ctx, task.ID)
			if err != nil || updated["status"] != "failed" || fake.installTraefikCalls != 0 || fake.uninstallTraefikCalls != 0 {
				t.Fatal("旧任务触发了组件变更", updated, err, fake)
			}
		})
	}
}

func TestSwarmDepartureDoesNotAffectStandaloneDockerPlugins(t *testing.T) {
	for _, id := range []string{"iquops-tinyslb", "iquops-frps", "iquops-cert"} {
		state := domain.State{Servers: []domain.Object{{"id": "server-one"}}, PluginInstances: []domain.Object{{"id": "instance", "serverId": "server-one", "pluginId": id, "status": "stopped"}}}
		impact, err := swarmUninstallReferenceImpact(state, "server-one", "")
		if err != nil || impact.Counts["pluginInstance"] != 0 || !instanceUsesEnvironment(state, state.PluginInstances[0], "docker") {
			t.Fatal("独立容器只应占用 Docker", id, impact, err)
		}
	}
}

func TestSwarmDepartureIgnoresGatewayContainer(t *testing.T) {
	state := domain.State{Servers: []domain.Object{{"id": "server-one"}}, Applications: []domain.Object{{"deploymentLocation": domain.Object{"runtimeKind": "docker", "deploymentManagerServerId": "server-one"}}}, GatewayRoutes: []domain.GatewayRoute{{ID: "route", ServerID: "server-one", Applied: domain.GatewayRouteRevision{Revision: "current"}}}}
	if _, err := swarmUninstallReferenceImpact(state, "server-one", ""); err != nil {
		t.Fatal("独立网关容器不应阻止退出 Swarm", err)
	}
}

func TestSwarmDepartureProtectsPersistedDeploymentAndGenerationWithoutMetrics(t *testing.T) {
	for _, scenario := range []struct {
		name  string
		state domain.State
	}{
		{"部署管理节点", domain.State{Applications: []domain.Object{{"deploymentLocation": domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": "server-one"}}}}},
		{"保留旧代节点", domain.State{Applications: []domain.Object{{"deploymentGenerations": domain.Object{"previous": domain.Object{"services": []domain.Object{{"serverId": "server-one"}}}}}}}},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			scenario.state.Servers = []domain.Object{{"id": "server-one"}, {"id": "server-other"}}
			if _, err := swarmUninstallReferenceImpact(scenario.state, "server-one", ""); err == nil || err.Error() != "SWARM_UNINSTALL_BLOCKED_DEPLOYMENT" {
				t.Fatal("空探测缓存绕过了现场引用", err)
			}
			if _, err := swarmUninstallReferenceImpact(scenario.state, "server-other", ""); err != nil {
				t.Fatal("错误阻断无关服务器", err)
			}
		})
	}
}
