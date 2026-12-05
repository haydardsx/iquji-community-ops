package application

import (
	"context"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type recordingGenerationOperationExecutor struct {
	fakeApplicationRuntimeExecutor
	applications []ApplicationServiceInput
}

func (e *recordingGenerationOperationExecutor) Apply(_ context.Context, input ApplicationServiceInput, _ string, _ bool) (ApplicationRuntimeSnapshot, error) {
	e.applications = append(e.applications, input)
	return e.snapshot, e.err
}

func generationOperationRuntime(t *testing.T) (*Runtime, context.Context) {
	t.Helper()
	r, _, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		for i := range state.Tasks {
			state.Tasks[i].Status = "succeeded"
		}
		for i := range state.OperationRuns {
			state.OperationRuns[i].Status = "succeeded"
		}
		config := state.ApplicationDeploymentConfigs[0]
		config["sourceConfig"] = domain.Object{"provider": "image", "image": "example.invalid/app@sha256:" + strings.Repeat("a", 64)}
		config["environmentVariables"] = []domain.Object{}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return r, ctx
}

func TestApplicationOperationCreationBlocksUnresolvedGeneration(t *testing.T) {
	for _, operation := range []string{"start", "stop", "restart", "uninstall"} {
		for _, phase := range []string{"preparing", "switching"} {
			t.Run(operation+"/"+phase, func(t *testing.T) {
				r, ctx := generationOperationRuntime(t)
				if err := r.Store.MutateState(ctx, func(state *domain.State) error {
					state.Applications[0]["deploymentGenerations"] = domain.Object{"pending": domain.Object{"id": "new", "phase": phase}}
					return nil
				}); err != nil {
					t.Fatal(err)
				}
				want := "APPLICATION_GENERATION_PENDING"
				if phase == "switching" {
					want = "APPLICATION_GENERATION_RECOVERY_REQUIRED"
				}
				if _, err := r.CreateApplicationOperation(ctx, "app_demo", operation, false); err == nil || err.Error() != want {
					t.Fatal("未决发布期间仍允许提交应用操作", err)
				}
			})
		}
	}
}

func TestQueuedApplicationOperationCannotTouchRetainedOrReplacedGeneration(t *testing.T) {
	for _, operation := range []string{"start", "stop", "restart", "uninstall"} {
		for _, scenario := range []string{"retained", "cleaned", "switching", "service_mapping"} {
			t.Run(operation+"/"+scenario, func(t *testing.T) {
				r, ctx := generationOperationRuntime(t)
				task, err := r.CreateApplicationOperation(ctx, "app_demo", operation, false)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
					t.Fatal(err)
				}
				want := "APPLICATION_GENERATION_STATE_CHANGED"
				if err := r.Store.MutateState(ctx, func(state *domain.State) error {
					app := state.Applications[0]
					config := state.ApplicationDeploymentConfigs[0]
					old := objectSlice(objectMapFromAny(config["swarmRuntime"])["services"])
					next := []domain.Object{{"slotKey": "one", "serviceName": "demo-next", "serverId": "server_demo", "replicas": 1}}
					generations := domain.Object{"current": domain.Object{"id": "new", "services": next}}
					switch scenario {
					case "retained":
						generations["previous"] = domain.Object{"id": "adopted", "services": old}
						want = "APPLICATION_GENERATION_CLEANUP_REQUIRED"
					case "switching":
						generations = domain.Object{"pending": domain.Object{"id": "new", "phase": "switching", "services": next}}
						want = "APPLICATION_GENERATION_RECOVERY_REQUIRED"
					case "service_mapping":
						generations = domain.Object{}
						objectMapFromAny(config["swarmRuntime"])["services"] = next
					}
					app["deploymentGenerations"] = generations
					return nil
				}); err != nil {
					t.Fatal(err)
				}
				executor := &recordingGenerationOperationExecutor{}
				r.ApplicationRuntimeExecutor = executor
				if result, err := r.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
					t.Fatal("Worker 未处理排队操作", result, err)
				}
				state, err := r.Store.LoadState(ctx)
				if err != nil || findTask(state.Tasks, task.ID).Status != "failed" || len(executor.applications) != 0 {
					t.Fatal("排队操作误触旧代或静默切换目标", err)
				}
				for _, run := range state.OperationRuns {
					if run.ID == task.ID && run.ErrorCode != want {
						t.Fatal("未按代际错误阻断", run.ErrorCode, want)
					}
				}
			})
		}
	}
}

func TestApplicationOperationKeepsConfirmedTargetAcrossHealthRefresh(t *testing.T) {
	r, ctx := generationOperationRuntime(t)
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.Applications[0]["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "current", "services": objectMapFromAny(state.ApplicationDeploymentConfigs[0]["swarmRuntime"])["services"]}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	request := WithTaskRequest(ctx, "stop-current", "stop-current-body")
	task, err := r.CreateApplicationOperation(request, "app_demo", "stop", false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		app := state.Applications[0]
		app["runtimeSnapshot"] = domain.Object{"checkedAt": domain.Now(), "status": "running"}
		objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])["activatedAt"] = domain.Now()
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &recordingGenerationOperationExecutor{}
	r.ApplicationRuntimeExecutor = executor
	if result, err := r.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
		t.Fatal(result, err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil || findTask(state.Tasks, task.ID).Status != "succeeded" || len(executor.applications) != 1 || executor.applications[0].Services[0].ServiceName != "demo-one" {
		t.Fatal("健康刷新导致原确认失效或操作目标改变", err)
	}
	if replay, err := r.CreateApplicationOperation(request, "app_demo", "stop", false); err != nil || replay.ID != task.ID {
		t.Fatal("重试未返回原任务", err)
	}
}

func TestQueuedMaintenanceReleaseCannotBypassGenerationBlocker(t *testing.T) {
	for _, kind := range []string{"previous", "pending", "cleaned"} {
		t.Run(kind, func(t *testing.T) {
			r, ctx := generationOperationRuntime(t)
			plan, err := r.CreateReleasePlan(ctx, "app_demo", nil)
			if err != nil {
				t.Fatal(err)
			}
			task, err := r.CreateApplicationReleaseOperation(ctx, "app_demo", stringValue(plan["id"]))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
				t.Fatal(err)
			}
			if err := r.Store.MutateState(ctx, func(state *domain.State) error {
				state.Applications[0]["deploymentGenerations"] = domain.Object{kind: domain.Object{"id": "other", "phase": "switching", "services": []domain.Object{{"serviceName": "still-running"}}}}
				if kind == "cleaned" {
					state.Applications[0]["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "new", "services": []domain.Object{{"slotKey": "one", "serviceName": "new-service", "serverId": "server_demo", "replicas": 1}}}}
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if result, err := r.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
				t.Fatal(result, err)
			}
			state, err := r.Store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			want := "APPLICATION_GENERATION_PENDING"
			if kind == "previous" {
				want = "APPLICATION_GENERATION_CLEANUP_REQUIRED"
			} else if kind == "cleaned" {
				want = "APPLICATION_GENERATION_STATE_CHANGED"
			}
			saved := findObject(state.ReleasePlans, stringValue(plan["id"]))
			if saved["status"] != "failed" || saved["errorCode"] != want {
				t.Fatal("维护任务在执行前未按代际阻断", saved["status"], saved["errorCode"])
			}
		})
	}
}

func TestMaintenanceReleaseCanTargetConfirmedCurrentGeneration(t *testing.T) {
	r, ctx := generationOperationRuntime(t)
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.Applications[0]["deploymentGenerations"] = domain.Object{"current": domain.Object{"id": "current", "services": []domain.Object{{"slotKey": "one", "serviceName": "current-service", "serverId": "server_demo", "replicas": 1}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	created, err := r.CreateReleasePlan(ctx, "app_demo", nil)
	if err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	plan := findObject(state.ReleasePlans, stringValue(created["id"]))
	if err := r.beginGeneration(ctx, plan); err != nil {
		t.Fatal("阻断了已经确认当前代的维护发布", err)
	}
	services := objectSlice(objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["swarmRuntime"])["services"])
	if len(services) != 1 || services[0]["serviceName"] != "current-service" {
		t.Fatal("维护计划没有固定当前物理服务")
	}
}
