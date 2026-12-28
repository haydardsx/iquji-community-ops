package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGenerationKeepsLogicalConfigAndBlocksUnsafeCleanup(t *testing.T) {
	config := domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"slotKey": "web", "serviceName": "example-web", "serverId": "server_a"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 8080, "protocol": "http"}}}, "releaseStrategy": "continuous", "readiness": domain.Object{"path": "/ready", "statusCodes": []int{200}}, "swarmRuntime": domain.Object{"replicas": domain.Object{"web": 2}}}
	plan := domain.Object{"id": "release_one", "applicationId": "app_a", "buildSnapshot": cloneDeploymentDeclaration(config)}
	app := domain.Object{"id": "app_a"}
	state := domain.State{Applications: []domain.Object{app}}
	swarm := deploymentRuntime(config)
	prepareGenerationPlan(state, plan, config)
	generation := objectMapFromAny(plan["generation"])
	candidate := objectSlice(generation["services"])[0]
	if candidate["serviceName"] == "example-web" || objectSlice(swarm["services"])[0]["serviceName"] != "example-web" {
		t.Fatal("候选代覆盖了逻辑配置")
	}
	if generationServices(swarm, "release_one")[0]["serviceName"] != candidate["serviceName"] {
		t.Fatal("重试改变了远端服务名称")
	}
	app["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "release_one", "services": generation["services"]}, "pending": domain.Object{"id": "release_two", "phase": "checking", "services": generationServices(swarm, "release_two")}}
	if _, _, err := generationForCleanup(app, "release_two"); err != nil {
		t.Fatal("核验失败的候选代必须允许手动清理", err)
	}
	if _, _, err := generationForCleanup(app, "release_one"); err == nil {
		t.Fatal("允许清理当前代")
	}
	observed := activeGenerationConfig(app, config)
	if objectSlice(observed["services"])[0]["serviceName"] != candidate["serviceName"] {
		t.Fatal("运行查询没有映射当前代")
	}
}

func TestGenerationReadinessRejectsPortVolumeAndUnconfirmedMigration(t *testing.T) {
	app := domain.Object{"id": "app_a"}
	state := domain.State{Applications: []domain.Object{app}}
	config := domain.Object{"runtimeKind": "swarm", "applicationId": "app_a", "services": []domain.Object{{"slotKey": "web", "serviceName": "example-web"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 8080, "protocol": "http"}}}, "releaseStrategy": "continuous", "readiness": domain.Object{"path": "/ready", "statusCodes": []int{204}}, "coexistenceConfirmed": true}
	if !runtimeReadinessAllPassed(generationReadiness(state, config)) {
		t.Fatal("双代发布不应要求安装网关")
	}
	for _, key := range []string{"volume", "port", "migration", "old", "none"} {
		testConfig := cloneDeploymentDeclaration(config)
		runtime := objectMapFromAny(testConfig["containerConfig"])
		testState := state
		testState.Applications = []domain.Object{cloneObject(app)}
		switch key {
		case "none":
			runtime["ports"] = []domain.Object{}
		case "volume":
			runtime["volumes"] = []domain.Object{{"name": "data", "target": "/data"}}
		case "port":
			runtime["ports"] = []domain.Object{{"name": "web", "targetPort": 8080, "protocol": "http", "publishedPort": 8080}}
		case "migration":
			testConfig["coexistenceConfirmed"] = false
		case "old":
			testState.Applications[0]["deploymentGenerations"] = domain.Object{"previous": domain.Object{"id": "old"}}
		}
		if runtimeReadinessAllPassed(generationReadiness(testState, testConfig)) {
			t.Fatal("未阻断不安全发布", key)
		}
	}
	for _, path := range []string{"http://example.test/ready", "//example.test/ready", "/ready\r\n"} {
		if validateReleaseStrategy(domain.Object{"releaseStrategy": "continuous", "readiness": domain.Object{"path": path, "statusCodes": []int{200}}}) == nil {
			t.Fatal("接受了非法探测路径", path)
		}
	}
}

func TestGenerationCleanupRequiresConfirmationAndReusesRequest(t *testing.T) {
	r, _, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		findObject(state.Applications, "app_demo")["deploymentGenerations"] = domain.Object{"previous": domain.Object{"id": "old", "phase": "retained", "services": []domain.Object{{"slotKey": "web", "serviceName": "example-old"}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	ctx = WithTaskRequest(ctx, "cleanup-one", "cleanup-digest")
	first, err := r.CreateGenerationCleanup(ctx, "app_demo", "old")
	if err != nil {
		t.Fatal(err)
	}
	if first.Status != "pending_confirmation" {
		t.Fatal("清理绕过了用户确认", first.Status)
	}
	again, err := r.CreateGenerationCleanup(ctx, "app_demo", "old")
	if err != nil || again.ID != first.ID {
		t.Fatal("重试创建了另一项清理", err)
	}
}

func TestGenerationRecoveryUsesOriginalPlanAndConfirms(t *testing.T) {
	r, _, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		app := findObject(state.Applications, "app_demo")
		app["deploymentGenerations"] = domain.Object{"pending": domain.Object{"id": "rel_recover", "phase": "checking"}}
		state.ReleasePlans = append(state.ReleasePlans, domain.Object{"id": "rel_recover", "applicationId": "app_demo", "status": "failed", "generation": domain.Object{"phase": "checking"}})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	request := WithTaskRequest(ctx, "recover-one", "recover-digest")
	first, err := r.CreateGenerationRecovery(request, "app_demo", "rel_recover")
	if err != nil || first.Status != "pending_confirmation" || first.Payload["releasePlanId"] != "rel_recover" {
		t.Fatal(first, err)
	}
	again, err := r.CreateGenerationRecovery(request, "app_demo", "rel_recover")
	if err != nil || again.ID != first.ID {
		t.Fatal("恢复重试创建重复操作", err)
	}
	if _, err = r.CreateGenerationRecovery(ctx, "app_demo", "rel_recover"); err == nil || err.Error() != "APPLICATION_GENERATION_OPERATION_ACTIVE" {
		t.Fatal("允许并行恢复原发布", err)
	}
	if _, err = r.CreateGenerationRecovery(ctx, "app_other", "rel_recover"); err == nil {
		t.Fatal("允许恢复其他应用代际")
	}
}

func TestGenerationCapacityEstimatesAdditionalReplicas(t *testing.T) {
	if got := generationMemoryRequired(200*1024*1024, 2, 3); got != 375*1024*1024 {
		t.Fatal(got)
	}
	if got := generationMemoryRequired(0, 0, 1); got != 80*1024*1024 {
		t.Fatal(got)
	}
	for raw, want := range map[string]float64{"1.5GiB": 1.5 * (1 << 30), "250MiB": 250 * (1 << 20), "10kB": 10000} {
		got, ok := dockerMemoryBytes(raw)
		if !ok || got != want {
			t.Fatal(raw, got, ok)
		}
	}
	if _, ok := dockerMemoryBytes("unknown"); ok {
		t.Fatal("接受未知内存单位")
	}
}

func TestGenerationRecoveryAfterReadinessBeforeFinalization(t *testing.T) {
	r, _, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		app := findObject(state.Applications, "app_demo")
		app["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "rel_switched", "phase": "active"}}
		state.ReleasePlans = append(state.ReleasePlans, domain.Object{"id": "rel_switched", "applicationId": "app_demo", "status": "jenkins_triggered", "generation": domain.Object{"phase": "ready"}})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	status, err := r.ApplicationGenerations(ctx, "app_demo")
	if err != nil || objectMapFromAny(status["current"])["recoveryRequired"] != true {
		t.Fatal("已就绪核验但未持久化制品结果的代际未标记可恢复", status, err)
	}
	task, err := r.CreateGenerationRecovery(ctx, "app_demo", "rel_switched")
	if err != nil || task.Status != "pending_confirmation" {
		t.Fatal("就绪核验完成后无法恢复原运行", task, err)
	}
	if _, err := r.CreateGenerationCleanup(ctx, "app_demo", "rel_switched"); err == nil {
		t.Fatal("当前代恢复入口意外开放清理")
	}
}

func TestMaintenanceReleaseDoesNotRewriteLogicalDraft(t *testing.T) {
	r, _, _ := seededJenkinsExecution(t)
	state, err := r.Store.LoadState(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	app := findObject(state.Applications, "app_demo")
	app["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "old", "services": []domain.Object{{"slotKey": "one", "serviceName": "demo-one-g-old"}}}}
	config, err := applicationReleaseConfig(state, "app_demo", nil)
	if err != nil {
		t.Fatal(err)
	}
	if objectSlice(config["services"])[0]["serviceName"] != "demo-one-g-old" {
		t.Fatal("维护发布未映射真实服务")
	}
	draft := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", "app_demo")
	if objectSlice(draft["services"])[0]["serviceName"] != "demo-one" {
		t.Fatal("发布预览污染了应用逻辑服务草稿")
	}
}

func TestContainerRecoveryFinalizationKeepsFactsAndFrozenInputs(t *testing.T) {
	r, task, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	planID := stringValue(task.Payload["releasePlanId"])
	const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	fake := &fakeApplicationRuntimeExecutor{snapshot: ApplicationRuntimeSnapshot{Availability: "available", Status: "degraded", CheckedAt: domain.Now()}}
	r.ApplicationRuntimeExecutor = fake
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		plan := findObject(st.ReleasePlans, planID)
		plan["status"] = "failed"
		plan["artifacts"] = []domain.Object{{"serviceSlotKey": "one", "serverId": "server_demo", "imageDigest": digest}}
		// 草稿变更不能覆盖原发布已经应用的冻结输入。
		findObjectBy(st.ApplicationDeploymentConfigs, "applicationId", "app_demo")["environmentVariables"] = []domain.Object{{"key": "CHANGED", "plainValue": "new-draft"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.finalizeContainerRelease(ctx, "app_demo", planID); err == nil || err.Error() != "APPLICATION_RELEASE_READBACK_FAILED" {
		t.Fatal("远端退化仍被恢复为成功", err)
	}
	state, _ := r.Store.LoadState(ctx)
	if findObject(state.ReleasePlans, planID)["status"] != "failed" {
		t.Fatal("失败回读改写了发布终态")
	}
	fake.snapshot.Status = "running"
	if err := r.finalizeContainerRelease(ctx, "app_demo", planID); err != nil {
		t.Fatal(err)
	}
	state, _ = r.Store.LoadState(ctx)
	plan := findObject(state.ReleasePlans, planID)
	app := findObject(state.Applications, "app_demo")
	if plan["status"] != "succeeded" || plan["imageDigest"] != digest || len(objectSlice(plan["artifacts"])) != 1 {
		t.Fatal("恢复遗失制品事实")
	}
	if objectMapFromAny(app["appliedInputSignatures"])["runtime"] != inputSignature(objectSlice(plan["configSnapshot"]), "runtime") || containsString(objectStringSlice(app["appliedRuntimeKeys"]), "CHANGED") {
		t.Fatal("恢复未记录原发布输入")
	}
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		delete(findObject(st.ReleasePlans, planID), "artifacts")
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.finalizeContainerRelease(ctx, "app_demo", planID); err == nil || err.Error() != "APPLICATION_GENERATION_DELIVERY_INCOMPLETE" {
		t.Fatal("缺失制品记录仍可完成恢复", err)
	}
}
