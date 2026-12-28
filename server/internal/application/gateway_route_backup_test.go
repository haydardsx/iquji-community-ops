package application

import (
	"bytes"
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGatewayRouteBackupPreservesTargetsAndRemapsAssets(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx := t.Context()
	route, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	state.Projects = []domain.Object{{"id": "project_one", "name": "示例项目"}}
	state.ApplicationAssets[0]["projectId"] = "project_one"
	state.Servers[0]["publicHost"] = "192.0.2.1"
	state.Servers[1]["publicHost"] = "192.0.2.9"
	state.PluginInstances[0]["version"] = "1.0.0"
	state.GatewayRoutes[0].Status = "active"
	state.GatewayRoutes[0].Applied = domain.GatewayRouteRevision{Revision: "remote-revision"}
	store := backupArchiveStoreStub{state: state}
	service := NewBackupArchiveService(store, "1.0.0", domain.BackupSchemaVersion)
	pkg, err := service.BuildPackage(ctx, domain.BackupOptions{RequestedScopes: []domain.BackupScope{domain.BackupScopeDomainsCertificates}})
	if err != nil {
		t.Fatal(err)
	}
	var data bytes.Buffer
	if err = WriteBackupArchive(&data, pkg, "", nil); err != nil {
		t.Fatal(err)
	}
	pkg, err = ReadBackupArchive(&data, "")
	if err != nil {
		t.Fatal(err)
	}
	if pkg.Manifest.RecordCounts["gatewayRoutes"] != 1 || pkg.Payload.Projects == nil || !slices.Contains(domain.BackupPayloadResourceIDs(pkg.Payload), route.ID) {
		t.Fatal("域名备份漏掉关联服务器、入口或应用")
	}
	target := domain.EmptyState()
	target.Servers = []domain.Object{{"id": "target_server", "publicHost": "192.0.2.1"}}
	target.Projects = []domain.Object{{"id": "target_project", "name": "示例项目"}}
	target.ApplicationAssets = []domain.Object{{"id": "target_app", "name": "订单服务", "projectId": "target_project"}}
	target.Domains = []domain.Object{{"id": "target_domain", "name": "orders.example.test"}}
	restore := func() {
		t.Helper()
		plan := buildRestoreObjectPlan(target, pkg.Payload, pkg.Manifest.EffectiveScopes, "upload_id", t.TempDir())
		if err = applyRestoreObjectPlan(&target, plan, domain.RestoreConflictOverwriteSelected); err != nil {
			t.Fatal(err)
		}
		if len(target.GatewayRoutes) != 1 {
			t.Fatal("入口丢失或重复")
		}
	}
	restore()
	restored := target.GatewayRoutes[0]
	if restored.ApplicationID != "target_app" || restored.ServerID != "target_server" || !slices.Equal(restored.DomainIDs, []string{"target_domain"}) ||
		restored.Status != "draft" || restored.Applied.Revision != "" || !slices.Equal(restored.Rules, input.Rules) || !slices.Equal(restored.Upstreams, input.Upstreams) {
		t.Fatalf("入口归属、状态或转发配置错误 %#v", restored)
	}
	if err = validateGatewayRoute(target, restored.ServerID, restored.GatewayRouteInput); err != nil {
		t.Fatal("恢复后域名关联不完整", err)
	}
	target.GatewayRoutes[0].Applied.Revision = "local-revision"
	restore()
	if target.GatewayRoutes[0].Applied.Revision != "local-revision" {
		t.Fatal("覆盖恢复丢失了本地已发布的入口修订")
	}
}
