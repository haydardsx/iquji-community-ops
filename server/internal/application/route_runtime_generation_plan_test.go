package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGenerationUsesApprovedRouteDeclaration(t *testing.T) {
	route := domain.Object{"id": "route_a", "applicationId": "app_a", "rules": []domain.Object{{"path": "/approved"}}, "domains": []domain.Object{{"id": "domain_a"}}, "lastApplied": domain.Object{"revision": "original"}}
	state := domain.State{Routes: []domain.Object{route}, Domains: []domain.Object{{"id": "domain_a", "name": "approved.example.com"}}}
	plan := domain.Object{"id": "plan_a", "applicationId": "app_a", "generation": domain.Object{}}
	captureGenerationRouteDeclarations(state, plan)
	route["rules"] = []domain.Object{{"path": "/draft"}}
	state.Domains[0]["name"] = "draft.example.com"
	frozen, err := generationRouteState(state, plan)
	if err != nil {
		t.Fatal(err)
	}
	if objectSlice(frozen.Routes[0]["rules"])[0]["path"] != "/approved" || frozen.Domains[0]["name"] != "approved.example.com" {
		t.Fatal("未批准草稿进入发布")
	}
	if objectSlice(state.Routes[0]["rules"])[0]["path"] != "/draft" {
		t.Fatal("覆盖了用户草稿")
	}
	objectMapFromAny(route["lastApplied"])["revision"] = "concurrent-change"
	if _, err = generationRouteState(state, plan); err == nil {
		t.Fatal("并发生效入口修改未阻断")
	}
}

func TestFreezeGenerationBatchPersistsCASAndRejectsReplacement(t *testing.T) {
	r, _, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	plan := domain.Object{"id": "plan_frozen", "applicationId": "app_demo", "generation": domain.Object{"phase": "switching"}}
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.ReleasePlans = append(state.ReleasePlans, plan)
		findObject(state.Applications, "app_demo")["deploymentGenerations"] = domain.Object{"pending": domain.Object{"id": "plan_frozen", "phase": "switching"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	batch := domain.Object{"applicationId": "app_demo", "revision": "plan_frozen", "expectedRevision": "previous"}
	if err := r.freezeGenerationRoutes(ctx, plan, batch, map[string]domain.Object{"route_a": {"revision": "next"}}); err != nil {
		t.Fatal(err)
	}
	if err := r.freezeGenerationRoutes(ctx, plan, domain.Object{"revision": "other"}, nil); err == nil {
		t.Fatal("重试覆盖了冻结批次")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	generation := objectMapFromAny(findObject(state.ReleasePlans, "plan_frozen")["generation"])
	if objectMapFromAny(generation["routeBatch"])["expectedRevision"] != "previous" {
		t.Fatal("CAS前置修订未持久化")
	}
	pending := objectMapFromAny(objectMapFromAny(findObject(state.Applications, "app_demo")["deploymentGenerations"])["pending"])
	if pending["routeRevision"] != "plan_frozen" || pending["previousRouteRevision"] != "previous" {
		t.Fatal("切流恢复意图不完整")
	}
}

func TestMaintenanceReleaseUpdatesPhysicalGenerationIdentity(t *testing.T) {
	app := domain.Object{"deploymentGenerations": domain.Object{"current": domain.Object{"id": "old", "services": []domain.Object{{"slotKey": "web", "serviceName": "web-g-old"}}}}}
	plan := domain.Object{"id": "maintenance", "buildSnapshot": domain.Object{"swarmRuntime": domain.Object{"services": []domain.Object{{"slotKey": "web", "serviceName": "web-g-old", "logicalServiceName": "web", "replicas": 3}}}}}
	rememberMaintenanceGeneration(app, plan)
	current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
	if current["id"] != "maintenance" || objectSlice(current["services"])[0]["replicas"] != 3 {
		t.Fatal("维护发布后当前代仍引用旧发布标签或副本数")
	}
}
