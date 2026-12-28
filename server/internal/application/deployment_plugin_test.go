package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestStoppedDeploymentPluginRejectsQueuedAndNewMutations(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	config := domain.Object{"runtimeKind": "swarm", "applicationId": "deployment", "deploymentManagerServerId": "manager"}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Applications = []domain.Object{{"id": "deployment", "name": "示例"}}
		state.ApplicationDeploymentConfigs = []domain.Object{config}
		state.PluginInstances = []domain.Object{{"id": "plugin", "pluginId": "iquops-deploy", "serverId": "manager", "status": "running"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := runtime.CreateApplicationOperation(ctx, "deployment", "stop", false)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances[0]["status"] = "stopped"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = runtime.executeApplicationServiceOperation(ctx, task); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_NOT_RUNNING" {
		t.Fatal("插件停用后已排队操作仍进入远端执行", err)
	}
	if _, err = runtime.CreateApplicationOperation(ctx, "deployment", "stop", false); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_NOT_RUNNING" {
		t.Fatal("插件停用后仍接受新操作", err)
	}
}

func TestDeploymentPluginUninstallKeepsRetainedRuntimeReferences(t *testing.T) {
	instance := domain.Object{"pluginId": "iquops-deploy", "serverId": "manager"}
	state := domain.State{Applications: []domain.Object{{"id": "deployment", "deploymentLocation": domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": "manager"}}}}
	if err := pluginLifecycleRemovalGuard(state, instance, "stop_plugin"); err != nil {
		t.Fatal("停用能力不应卸载运行服务", err)
	}
	if err := deploymentPluginRemovalGuard(state, instance); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("卸载漏掉已部署的管理节点", err)
	}
	state.Applications[0] = domain.Object{"id": "deployment", "deploymentGenerations": domain.Object{"previous": domain.Object{"id": "old-release"}}}
	state.ReleasePlans = []domain.Object{{"id": "old-release", "deploymentManagerServerId": "manager"}}
	if err := deploymentPluginRemovalGuard(state, instance); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("卸载漏掉待清理旧代", err)
	}
	state.Applications = nil
	if err := deploymentPluginRemovalGuard(state, instance); err != nil {
		t.Fatal("已清理的发布历史阻止卸载", err)
	}
}
