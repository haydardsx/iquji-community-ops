package application

import (
	"errors"
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestFailedPluginInstallRetriesSameInstanceAndConfirmedPermissions(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginPackages = []domain.Object{pkg}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{err: errors.New("PLUGIN_BINARY_UPLOAD_FAILED")}
	r.PluginExecutor = executor
	first, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: stringValue(pkg["id"]), Permissions: []string{"echo"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, first); err == nil {
		t.Fatal("安装失败未返回错误")
	}
	id := stringValue(first.Payload["instanceId"])
	if err = store.MutateState(ctx, func(state *domain.State) error {
		// 清理历史记录不应抹去实例自身的失败安装证据。
		state.Tasks = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	public, err := r.PluginInstances(ctx, "srv_gateway")
	if err != nil || objectSlice(public["items"])[0]["canRetryInstall"] != true {
		t.Fatal("失败实例没有可重试入口", err)
	}
	input := PluginOperationInput{Action: "install_plugin", InstanceID: id, PackageID: stringValue(pkg["id"])}
	retryCtx := WithTaskRequest(ctx, "retry-install", "retry-install-snapshot")
	retry, err := r.RequestPluginOperation(retryCtx, "srv_gateway", input)
	if err != nil {
		t.Fatal(err)
	}
	again, err := r.RequestPluginOperation(retryCtx, "srv_gateway", input)
	if err != nil || retry.ID != again.ID || retry.Status != "pending_confirmation" || retry.Payload["instanceId"] != id || retry.Payload["retryInstallOperationId"] != first.ID {
		t.Fatal("重试未保留实例、原失败来源或确认/幂等边界", err)
	}
	if !slices.Equal(objectStringSlice(retry.Payload["permissions"]), []string{"echo"}) {
		t.Fatal("重试丢失了原授权")
	}
	executor.err = nil
	for range 2 {
		if _, err = r.executePluginTask(ctx, retry); err != nil {
			t.Fatal(err)
		}
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["id"] != id || state.PluginInstances[0]["status"] != "running" || len(executor.inputs) != 2 {
		t.Fatal("重试重复创建实例或重复执行已完成安装")
	}
	if _, err := r.RequestPluginOperation(ctx, "srv_gateway", input); err == nil || err.Error() != "PLUGIN_INSTANCE_ALREADY_EXISTS" {
		t.Fatal("成功实例被重新安装", err)
	}
}

func TestPluginInstallRetryRejectsScopeAndGrantChanges(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	pkg, next := pluginTestPackage("1.0.0", []string{"echo", "admin"}), pluginTestPackage("1.1.0", []string{"echo", "admin"})
	instance := domain.Object{"id": "instance", "serverId": "server", "pluginId": "example-echo", "packageId": pkg["id"], "version": "1.0.0", "config": domain.Object{}, "permissions": []string{"echo"}, "status": "failed", "installationOperationId": "failed", "failedInstallOperationId": "failed"}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server"}, {"id": "other"}}
		state.PluginPackages = []domain.Object{pkg, next}
		state.PluginInstances = []domain.Object{instance}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, server, want string
		input              PluginOperationInput
	}{
		{"越界服务器", "other", "PLUGIN_INSTANCE_NOT_FOUND", PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: stringValue(pkg["id"])}},
		{"缺失实例", "server", "PLUGIN_INSTANCE_NOT_FOUND", PluginOperationInput{Action: "install_plugin", InstanceID: "unknown", PackageID: stringValue(pkg["id"])}},
		{"换版本", "server", "PLUGIN_PACKAGE_MISMATCH", PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: stringValue(next["id"])}},
		{"换插件", "server", "PLUGIN_ID_MISMATCH", PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: "iquops-health@1.0.0"}},
		{"新权限", "server", "PLUGIN_INSTALL_RETRY_CONFIG_CHANGED", PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: stringValue(pkg["id"]), Permissions: []string{"echo", "admin"}}},
		{"配置变更", "server", "PLUGIN_INSTALL_RETRY_CONFIG_CHANGED", PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: stringValue(pkg["id"]), Config: domain.Object{"changed": true}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := r.RequestPluginOperation(ctx, test.server, test.input); err == nil || err.Error() != test.want {
				t.Fatal("安装重试边界未拒绝", err)
			}
		})
	}
	input := PluginOperationInput{Action: "install_plugin", InstanceID: "instance", PackageID: stringValue(pkg["id"])}
	retry, err := r.RequestPluginOperation(ctx, "server", input)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances[0]["permissions"] = []string{}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.executePluginTask(ctx, retry); err == nil || err.Error() != "PLUGIN_INSTALL_RETRY_CONFIG_CHANGED" {
		t.Fatal("Worker 未拒绝排队后变更的授权", err)
	}
}

func TestLegacyFailedInstallRequiresFailedTaskEvidence(t *testing.T) {
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	instance := domain.Object{"id": "instance", "serverId": "server", "pluginId": "example-echo", "packageId": pkg["id"], "status": "failed"}
	state := domain.State{PluginInstances: []domain.Object{instance}}
	if failedPluginInstallation(state, instance) != nil {
		t.Fatal("仅凭 failed 状态允许重装")
	}
	state.Tasks = []domain.Task{{ID: "old-install", Action: "install_plugin", Status: "failed", TargetKind: "server", TargetID: "server", Payload: domain.Object{"instanceId": "instance", "packageId": pkg["id"], "packageSnapshot": pkg}}}
	if failedPluginInstallation(state, instance) == nil {
		t.Fatal("旧安装失败证据未兼容")
	}
	state.Tasks[0].Status = "succeeded"
	if failedPluginInstallation(state, instance) != nil {
		t.Fatal("已完成安装的运行故障被误识别为安装失败")
	}
}
