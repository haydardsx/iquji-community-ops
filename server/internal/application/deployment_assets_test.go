package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestIndependentDeploymentsKeepExplicitSelectionAndDeletionBoundaries(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	asset, err := r.SaveApplicationAsset(ctx, "", domain.Object{"name": "示例", "projectId": domain.BuiltinProjectID})
	if err != nil {
		t.Fatal(err)
	}
	id := stringValue(asset["id"])
	one, err := r.CreateDeployment(ctx, id, domain.Object{"name": "开发", "templateId": "demo-frontend"})
	if err != nil {
		t.Fatal(err)
	}
	if selected, err := r.ResolveDeployment(ctx, id, ""); err != nil || selected != one["id"] {
		t.Fatal(selected, err)
	}
	two, err := r.CreateDeployment(ctx, id, domain.Object{"name": "生产", "templateId": "demo-frontend"})
	if err != nil {
		t.Fatal(err)
	}
	if one["id"] == two["id"] || one["applicationId"] != id || two["applicationId"] != id {
		t.Fatal("部署没有独立身份")
	}
	if _, err = r.ResolveDeployment(ctx, id, ""); err == nil || err.Error() != "DEPLOYMENT_SELECTION_REQUIRED" {
		t.Fatal("多部署未拒绝隐式选择", err)
	}
	if _, err = r.ResolveDeployment(ctx, id, "dep_other"); err == nil {
		t.Fatal("允许越界部署选择")
	}
	if _, err = r.SaveApplicationAsset(ctx, id, domain.Object{"sourceConfig": domain.Object{}}); err == nil {
		t.Fatal("资产接受了运行配置")
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	first := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(one["id"]))
	second := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(two["id"]))
	if first == nil || second == nil || first["id"] == second["id"] {
		t.Fatal("部署草稿发生共享")
	}
	if err = r.DeleteApplicationAsset(ctx, id); err == nil {
		t.Fatal("允许删除仍有部署的资产")
	}
	for _, deployment := range []domain.Object{one, two} {
		if err = r.DeleteObject(ctx, "applications", stringValue(deployment["id"])); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = r.ApplicationAsset(ctx, id); err != nil {
		t.Fatal("删除部署同时删除了资产", err)
	}
	if err = r.DeleteApplicationAsset(ctx, id); err != nil {
		t.Fatal(err)
	}
}

func TestDeploymentBackupPreservesAssetGroupingAndEmptyAssets(t *testing.T) {
	source := domain.EmptyState()
	source.Projects = []domain.Object{{"id": "project_source", "name": "项目"}}
	source.ApplicationAssets = []domain.Object{{"id": "asset_source", "projectId": "project_source", "name": "应用"}, {"id": "asset_empty", "projectId": "project_source", "name": "未部署"}}
	source.Applications = []domain.Object{{"id": "dep_dev", "parentApplicationId": "asset_source", "projectId": "project_source", "name": "应用", "deploymentName": "开发"}, {"id": "dep_prod", "parentApplicationId": "asset_source", "projectId": "project_source", "name": "应用", "deploymentName": "生产"}}
	payload := domain.BuildBackupPayload(source, "1", []domain.BackupScope{domain.BackupScopeProjects}, false)
	destination := domain.EmptyState()
	destination.Projects = []domain.Object{{"id": "project_destination", "name": "项目"}}
	destination.ApplicationAssets = []domain.Object{{"id": "asset_destination", "projectId": "project_destination", "name": "应用"}}
	destination.Applications = []domain.Object{{"id": "dep_existing", "parentApplicationId": "asset_destination", "projectId": "project_destination", "name": "应用", "deploymentName": "开发"}}
	plan := buildRestoreObjectPlan(destination, payload, []domain.BackupScope{domain.BackupScopeProjects}, "restore", t.TempDir())
	if err := applyRestoreObjectPlan(&destination, plan, domain.RestoreConflictOverwriteSelected); err != nil {
		t.Fatal(err)
	}
	if len(destination.ApplicationAssets) != 2 || len(destination.Applications) != 2 {
		t.Fatalf("恢复重复或丢失资产/部署: %v %v", destination.ApplicationAssets, destination.Applications)
	}
	for _, deployment := range destination.Applications {
		if deployment["parentApplicationId"] != "asset_destination" {
			t.Fatal("部署失去资产归属", deployment)
		}
	}
	if findObject(destination.Applications, "dep_existing") == nil {
		t.Fatal("覆盖恢复改变了既有部署身份")
	}
}

func TestGenerationCleanupRejectsRemotelyActiveService(t *testing.T) {
	status := gateway.Status{Routes: map[string]gateway.RouteSpec{"r": {ApplicationID: "other_deployment", Sources: []gateway.BackendSource{{ServiceID: "old_service"}}}}}
	if err := checkGenerationCleanupRoutes(status, []string{"old_service"}); err == nil || err.Error() != "APPLICATION_GENERATION_ACTIVE" {
		t.Fatal("仅凭本地旧代记录允许删除正在接流的服务", err)
	}
	if err := checkGenerationCleanupRoutes(status, []string{"unused_service"}); err != nil {
		t.Fatal(err)
	}
}

func TestGatewayAdoptionRestoresVerifiedSocketWithoutOverwritingConflict(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "local_server"}}
	meta := domain.Object{"id": "plugin_gateway", "serverId": "remote_server", "pluginId": "iquops-tinyslb", "version": "1.0.0", "packageId": "iquops-tinyslb@1.0.0", "socket": "/opt/iquops/plugins/plugin_gateway/rpc/plugin.sock"}
	report := domain.Object{"gatewayInstances": []domain.Object{meta}}
	importDiscoveredGatewayInstances(&state, report, map[string]string{"remote_server": "local_server"})
	if len(state.PluginInstances) != 1 || state.Servers[0]["tinyslbSocket"] != meta["socket"] || meta["importState"] != "managed" {
		t.Fatal(state.PluginInstances, meta)
	}
	state.Servers[0]["tinyslbSocket"] = "/run/other.sock"
	importDiscoveredGatewayInstances(&state, report, map[string]string{"remote_server": "local_server"})
	if state.Servers[0]["tinyslbSocket"] != "/run/other.sock" || meta["importState"] != "conflict" {
		t.Fatal("接管覆盖了已有入口", meta)
	}
}
