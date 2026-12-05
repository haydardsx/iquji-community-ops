package application

import (
	"reflect"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestOperationActivityRestoresActiveAndUnreadWithResourceAncestry(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Projects = []domain.Object{{"id": "project_example"}}
		state.Applications = []domain.Object{{"id": "application_example", "projectId": "project_example"}}
		state.Routes = []domain.Object{{"id": "route_example", "applicationId": "application_example"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "application_example", "buildServerId": "server_build", "gatewayServerId": "server_gateway"}}
		state.Tasks = []domain.Task{{ID: "pending", Status: "pending_confirmation"}}
		state.OperationRuns = []domain.OperationRun{
			{ID: "route", TargetKind: "route", TargetID: "route_example", Status: "running", UpdatedAt: "2026-01-01T00:00:00Z"},
			{ID: "secret", TargetKind: "secret_asset", TargetID: "secret_example", Status: "succeeded", UpdatedAt: "2026-01-01T00:01:00Z"},
			{ID: "pending", TargetKind: "server", TargetID: "server_gateway", Status: "queued", UpdatedAt: "2026-01-01T00:01:00Z"},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	activity, err := runtime.OperationActivity(ctx, TaskQuery{})
	if err != nil {
		t.Fatal(err)
	}
	if activity["activeCount"] != 1 || activity["unreadCount"] != 1 {
		t.Fatal("运行中或未读的任务数不正确")
	}
	page, err := runtime.ListOperationRuns(ctx, TaskQuery{ProjectID: "project_example", ServerID: "server_build"})
	if err != nil || page["total"] != 1 {
		t.Fatal("按项目和服务器筛选后的任务数不正确")
	}
	row := page["items"].([]map[string]any)[0]
	scope := row["scope"].(OperationScope)
	if scope.ApplicationID != "application_example" || scope.Navigation != "plugins" || scope.PluginID != "iquops-tinyslb" || len(scope.ServerIDs) != 2 {
		t.Fatal("任务关联的应用、导航或服务器数量不正确")
	}
	if err := runtime.MarkOperationRead(ctx, "secret", "succeeded", "2026-01-01T00:01:00Z"); err != nil {
		t.Fatal(err)
	}
	activity, err = runtime.OperationActivity(ctx, TaskQuery{})
	if err != nil || activity["unreadCount"] != 0 || activity["activeCount"] != 1 {
		t.Fatal("标记已读后未读数或运行中任务数不正确")
	}
}

func TestOperationActivityFollowsAssetAndPluginEntrypoints(t *testing.T) {
	state := domain.State{
		ApplicationAssets: []domain.Object{{"id": "asset_example"}},
		Applications:      []domain.Object{{"id": "deployment_example"}},
		Servers:           []domain.Object{{"id": "server_example"}},
		Domains:           []domain.Object{{"id": "domain_example"}},
		Tasks: []domain.Task{{ID: "template_operation", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset_example", Payload: domain.Object{
			"plan": domain.Object{"deploymentId": "deployment_pending"},
		}}},
	}
	for _, test := range []struct {
		run        domain.OperationRun
		navigation string
		pluginID   string
	}{
		{domain.OperationRun{Action: "rotate_secret_asset", TargetKind: "secret_asset", TargetID: "secret_example"}, "secrets", ""},
		{domain.OperationRun{Action: "update_domains", TargetKind: "domains", TargetID: "domain_example"}, "domains", ""},
		{domain.OperationRun{Action: "install_docker_engine", TargetKind: "server", TargetID: "server_example"}, "servers", ""},
		{domain.OperationRun{Action: "install_docker_swarm", TargetKind: "server", TargetID: "server_example"}, "servers", ""},
		{domain.OperationRun{Action: "install_jenkins", TargetKind: "server", TargetID: "server_example"}, "plugins", "iquops-deploy"},
		{domain.OperationRun{Action: string(certificateHandoverAction), TargetKind: "server", TargetID: "server_example"}, "plugins", "iquops-cert"},
		{domain.OperationRun{Action: "rebind_monitoring_agent", TargetKind: "server", TargetID: "server_example"}, "plugins", "iquops-health"},
		{domain.OperationRun{Action: "request_jenkins_release", TargetKind: "application", TargetID: "deployment_example"}, "plugins", "iquops-deploy"},
		{domain.OperationRun{Action: "import_plugin_package", TargetKind: "plugin_package", TargetID: "package_example"}, "plugins", ""},
		{domain.OperationRun{ID: "template_operation", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset_example"}, "application-templates", ""},
	} {
		scope := operationScope(state, test.run)
		if scope.Navigation != test.navigation || scope.PluginID != test.pluginID || !scope.Reachable {
			t.Fatalf("%s 的活动未指向可达入口: %+v", test.run.Action, scope)
		}
	}
	state.ApplicationAssets = nil
	scope := operationScope(state, domain.OperationRun{ID: "template_operation", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset_example"})
	if scope.Reachable {
		t.Fatal("模板目标资产删除后不应点亮不可达入口")
	}
}

func TestMigrationActivityReadsOriginalOwnershipAndClearsViewedResults(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	const updated = "2026-01-01T00:01:00Z"
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server_example"}, {"id": "server_other"}}
		state.PluginInstances = []domain.Object{{"id": "monitor_new", "serverId": "server_example", "pluginId": "iquops-health"}, {"id": "certificate_new", "serverId": "server_example", "pluginId": "iquops-cert"}}
		state.Tasks = []domain.Task{
			{ID: "handover", Action: string(certificateHandoverAction), TargetKind: "server", TargetID: "server_example", Payload: domain.Object{"pluginInstanceId": "certificate_original"}, QueueResources: []domain.TaskResourceLock{{Key: "server:server_other"}}},
			{ID: "rebind", Action: "rebind_monitoring_agent", TargetKind: "server", TargetID: "server_example", Payload: domain.Object{"sourceAgentId": "original_agent", "oldServerId": "old_server"}},
		}
		state.OperationRuns = []domain.OperationRun{
			{ID: "handover", Action: string(certificateHandoverAction), TargetKind: "server", TargetID: "server_example", Status: "succeeded", UpdatedAt: updated},
			{ID: "rebind", Action: "rebind_monitoring_agent", TargetKind: "server", TargetID: "server_example", Status: "succeeded", UpdatedAt: updated},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	before, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ id, plugin, instance string }{
		{"handover", "iquops-cert", "certificate_original"},
		{"rebind", "iquops-health", ""},
	} {
		query := TaskQuery{PluginID: test.plugin, ServerID: "server_example", InstanceID: test.instance}
		activity, err := runtime.OperationActivity(ctx, query)
		if err != nil || activity["unreadCount"] != 1 {
			t.Fatalf("迁移日志缺少未读聚合：%s %+v %v", test.id, activity, err)
		}
		scope := activity["items"].([]map[string]any)[0]["scope"].(OperationScope)
		if scope.Navigation != "plugins" || !scope.Reachable || scope.InstanceID != test.instance || !reflect.DeepEqual(scope.ServerIDs, []string{"server_example"}) {
			t.Fatalf("迁移日志归属不准确：%+v", scope)
		}
		page, err := runtime.ListOperationRuns(ctx, query)
		if err != nil || page["total"] != 1 {
			t.Fatalf("未读入口不能查询同一日志：%+v %v", page, err)
		}
		if err := runtime.MarkOperationRead(ctx, test.id, "succeeded", updated); err != nil {
			t.Fatal(err)
		}
		activity, err = runtime.OperationActivity(ctx, query)
		if err != nil || activity["unreadCount"] != 0 {
			t.Fatalf("已读迁移日志未清除提示：%+v %v", activity, err)
		}
	}
	for _, query := range []TaskQuery{{PluginID: "iquops-health", InstanceID: "monitor_new"}, {PluginID: "iquops-cert", InstanceID: "certificate_new"}, {ServerID: "server_other"}} {
		page, err := runtime.ListOperationRuns(ctx, query)
		if err != nil || page["total"] != 0 {
			t.Fatalf("历史迁移被误分配给当前实例或其他服务器：%+v %v", page, err)
		}
	}
	after, err := store.LoadState(ctx)
	if err != nil || !reflect.DeepEqual(before.Tasks, after.Tasks) || !reflect.DeepEqual(before.OperationRuns, after.OperationRuns) {
		t.Fatal("查询投影或已读确认改写了历史任务身份")
	}
}

func TestOperationLogsPaginateInStableChronologicalOrder(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.RuntimeLogs = []domain.RuntimeLog{
			{ID: "log_b", OperationRunID: "operation_example", Timestamp: "2026-01-01T00:01:00Z"},
			{ID: "log_a", OperationRunID: "operation_example", Timestamp: "2026-01-01T00:00:00Z"},
			{ID: "log_other", OperationRunID: "operation_other", Timestamp: "2026-01-01T00:00:00Z"},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	page, err := runtime.ListRuntimeLogsPage(ctx, "", "", "operation_example", 2, 1, "asc")
	if err != nil || page["total"] != 2 || len(page["items"].([]domain.RuntimeLog)) != 1 || page["items"].([]domain.RuntimeLog)[0].ID != "log_b" {
		t.Fatal("升序日志的第二页缺少预期记录")
	}
	latest, err := runtime.ListRuntimeLogsPage(ctx, "", "", "operation_example", 1, 1, "desc")
	if err != nil || latest["items"].([]domain.RuntimeLog)[0].ID != "log_b" {
		t.Fatal("倒序日志的第一页缺少最新记录")
	}
}
