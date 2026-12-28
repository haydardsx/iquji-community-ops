package application

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type snapshotCleanupResultExecutor struct{ fakePluginExecutor }

func (e *snapshotCleanupResultExecutor) Execute(ctx context.Context, input PluginExecutionInput) (domain.Object, error) {
	result, err := e.fakePluginExecutor.Execute(ctx, input)
	result["snapshotCleanupPending"] = true
	return result, err
}

func TestPluginUpgradeCleanupWarningKeepsConfirmedTaskSuccessful(t *testing.T) {
	for _, builtin := range []bool{true, false} {
		name := "随包升级保留清理警告"
		if !builtin {
			name = "外部结果不能伪造随包清理警告"
		}
		t.Run(name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			old := pluginTestPackage("1.0.0", []string{"echo", "admin"})
			config := domain.Object{}
			permissions := []string{"echo"}
			if builtin {
				old = pluginPackage(domain.EmptyState(), "iquops-cert@1.0.0")
				config = domain.Object{"certificateAccountId": "account-example", "provider": "letsencrypt", "termsAccepted": true}
				permissions = []string{"certificate-request"}
			}
			manifest, err := pluginManifest(old)
			if err != nil {
				t.Fatal(err)
			}
			// 新版包仅作为任务层夹具，不通过导入入口放开随包标识或更改来源校验。
			next := cloneObject(old)
			manifest.Version = "1.1.0"
			next["id"], next["manifest"], next["digest"] = manifest.ID+"@"+manifest.Version, pluginObject(manifest), strings.Repeat("b", 64)
			instance := domain.Object{
				"id": "instance-example", "serverId": "srv_gateway", "pluginId": manifest.ID,
				"packageId": old["id"], "version": "1.0.0", "status": "running",
				"config": config, "permissions": permissions, "hostBindings": []domain.Object{},
				"lastErrorCode": "PLUGIN_SNAPSHOT_CLEANUP_FAILED",
			}
			if err := store.MutateState(ctx, func(state *domain.State) error {
				state.PluginPackages = []domain.Object{next}
				if !builtin {
					state.PluginPackages = append(state.PluginPackages, old)
				}
				state.PluginInstances = []domain.Object{instance}
				if builtin {
					state.CertificateAccounts = []domain.Object{{
						"id": "account-example", "name": "示例签发账户",
						"config": domain.Object{"provider": "letsencrypt", "termsAccepted": true}, "hostBindings": []domain.Object{},
					}}
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			executor := &snapshotCleanupResultExecutor{}
			r.BuiltinPluginExecutor, r.PluginExecutor = executor, executor
			task, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{
				Action: "upgrade_plugin", InstanceID: "instance-example", PackageID: stringValue(next["id"]),
				Config: config, Permissions: permissions,
			})
			if err != nil {
				t.Fatal(err)
			}
			runTemplateExampleTask(t, ctx, r, task, "succeeded")
			state := readState(t, ctx, r)
			current := findObject(state.PluginInstances, "instance-example")
			if current["packageId"] != next["id"] || current["version"] != "1.1.0" || current["status"] != "running" {
				t.Fatal("已核验的新版本被清理警告阻止写回", current)
			}
			if !slices.Equal(objectStringSlice(current["permissions"]), permissions) || len(pluginBindings(current["hostBindings"])) != 0 {
				t.Fatal("升级扩大了原有授权或绑定", current)
			}
			if current["lastErrorCode"] != nil || current["lastAppliedPluginTask"] != "upgrade_plugin:"+task.ID {
				t.Fatal("成功升级保留了错误状态或缺少完成标识", current)
			}
			if len(executor.inputs) != 1 || executor.inputs[0].builtin != builtin ||
				!slices.Equal(executor.inputs[0].HostPolicy.Permissions, permissions) || len(executor.inputs[0].HostPolicy.Bindings) != 0 {
				t.Fatal("Worker 未按已确认的来源和授权调用执行器", executor.inputs)
			}
			run, err := r.GetOperationRun(ctx, task.ID)
			if err != nil {
				t.Fatal(err)
			}
			wantSummary := "插件操作已完成并核验"
			if builtin {
				wantSummary = "插件升级已完成并核验，旧快照待清理"
			}
			if run["summary"] != wantSummary || stringValue(run["errorCode"]) != "" {
				t.Fatal("成功操作没有返回正确摘要", run)
			}
			logs, err := r.ListRuntimeLogs(ctx, "server", "srv_gateway", task.ID)
			if err != nil {
				t.Fatal(err)
			}
			warnings := 0
			for _, entry := range logs {
				if entry.Phase != "snapshot-cleanup" {
					continue
				}
				warnings++
				if entry.Source != "plugin" || entry.Level != "warn" || entry.OperationRunID != task.ID || !strings.Contains(entry.Message, "旧快照清理未完成") {
					t.Fatal("快照清理警告缺少可查询的任务归属或原因", entry)
				}
			}
			if (builtin && warnings != 1) || (!builtin && warnings != 0) {
				t.Fatalf("快照清理警告未遵循包来源，随包 %t，警告数 %d", builtin, warnings)
			}
		})
	}
}
