package application

import (
	"context"
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type fakePluginExecutor struct {
	inputs []PluginExecutionInput
	err    error
}

func (e *fakePluginExecutor) Execute(_ context.Context, input PluginExecutionInput) (domain.Object, error) {
	e.inputs = append(e.inputs, input)
	return domain.Object{"status": "running", "health": domain.Object{"status": "healthy"}}, e.err
}

func TestPluginWorkerPersistsIntentAndKeepsOldVersionOnFailure(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	pkg, next := pluginTestPackage("1.0.0", []string{"echo"}), pluginTestPackage("1.1.0", []string{"echo"})
	if err := store.MutateState(ctx, func(state *domain.State) error { state.PluginPackages = []domain.Object{pkg, next}; return nil }); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{}
	runtime.PluginExecutor = executor
	install, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: stringValue(pkg["id"]), Permissions: []string{"echo"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = runtime.executePluginTask(ctx, install); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["status"] != "running" {
		t.Fatal("安装状态未保存")
	}
	if len(executor.inputs) != 1 || executor.inputs[0].OperationID != install.ID {
		t.Fatal("RPC 幂等身份缺失")
	}
	id := stringValue(state.PluginInstances[0]["id"])
	upgrade, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "upgrade_plugin", InstanceID: id, PackageID: stringValue(next["id"]), Permissions: []string{"echo"}})
	if err != nil {
		t.Fatal(err)
	}
	executor.err = errors.New("PLUGIN_HEALTH_FAILED")
	if _, err = runtime.executePluginTask(ctx, upgrade); err == nil {
		t.Fatal("失败升级未返回错误")
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["version"] != "1.0.0" || state.PluginInstances[0]["packageId"] != pkg["id"] {
		t.Fatal("失败升级覆盖了旧版本")
	}
	invoke, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: id, PluginAction: "echo", Arguments: domain.Object{"message": "hello"}})
	if err != nil {
		t.Fatal(err)
	}
	if err = store.MutateState(ctx, func(state *domain.State) error { state.PluginInstances[0]["permissions"] = []string{}; return nil }); err != nil {
		t.Fatal(err)
	}
	before := len(executor.inputs)
	if _, err = runtime.executePluginTask(ctx, invoke); err == nil {
		t.Fatal("Worker 未重检已撤销权限")
	}
	if len(executor.inputs) != before {
		t.Fatal("撤权后仍调用执行器")
	}
}

func TestPluginUninstallRecoveredAfterStateRemovalDoesNotRepeatRemote(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginPackages = []domain.Object{pkg}
		state.PluginInstances = []domain.Object{{"id": "plugin-delete", "serverId": "srv_gateway", "pluginId": "example-echo", "packageId": pkg["id"], "version": "1.0.0", "config": domain.Object{}, "permissions": []string{"echo"}, "status": "running"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{}
	runtime.PluginExecutor = executor
	task, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "uninstall_plugin", InstanceID: "plugin-delete"})
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err = runtime.executePluginTask(ctx, task); err != nil {
			t.Fatal(err)
		}
	}
	if len(executor.inputs) != 1 {
		t.Fatal("已卸载实例重复执行远端删除")
	}
}
