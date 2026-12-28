package application

import (
	"context"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestGenerationRecoveryAfterStoreReopenAndWorkerLeaseExpiry(t *testing.T) {
	r, originalTask, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	planID := stringValue(originalTask.Payload["releasePlanId"])
	var reads atomic.Int32
	_, remote, _ := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
		switch {
		case strings.HasPrefix(cmd, "docker service ls"):
			return "demo-one", 0
		case strings.HasPrefix(cmd, "docker service inspect 'demo-one'"):
			return fmt.Sprintf("{\"ID\":\"new-service\",\"Spec\":{\"Mode\":{\"Replicated\":{}},\"Labels\":{\"iquops.owner\":\"iquops\",\"iquops.application-id\":\"app_demo\",\"iquops.service-slot\":\"one\",\"iquops.release-plan\":%q}}}", planID), 0
		case strings.Contains(cmd, "nsenter") && strings.Contains(cmd, "/ready") && strings.Contains(cmd, "label=com.docker.swarm.service.id=new-service"):
			reads.Add(1)
			return "204\n", 0
		}
		return "", 1
	})
	delete(remote, "id")
	const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		for key, value := range remote {
			findObject(st.Servers, "server_demo")[key] = value
		}
		domain.NormalizeServerConnections(st.Servers)
		plan := findObject(st.ReleasePlans, planID)
		plan["status"] = "failed"
		build := objectMapFromAny(plan["buildSnapshot"])
		build["sourceSnapshot"] = domain.Object{"provider": "image", "image": "example.invalid/app@" + digest}
		build["releaseStrategy"], build["readiness"] = "continuous", domain.Object{"path": "/ready", "statusCodes": []int{204}}
		services := objectSlice(deploymentRuntime(build)["services"])
		plan["generation"] = domain.Object{"phase": "ready", "services": services}
		plan["artifacts"] = []domain.Object{{"serviceSlotKey": "one", "serverId": "server_demo", "imageDigest": digest}}
		findObject(st.Applications, "app_demo")["deploymentGenerations"] = domain.Object{
			"current":  domain.Object{"id": planID, "phase": "active", "services": services},
			"previous": domain.Object{"id": "retained", "phase": "retained", "services": []domain.Object{{"serviceName": "old-service"}}},
		}
		for i := range st.Tasks {
			st.Tasks[i].Status = "failed"
		}
		for i := range st.OperationRuns {
			st.OperationRuns[i].Status = "failed"
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := r.CreateGenerationRecovery(ctx, "app_demo", planID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	claimed, err := r.Store.ClaimNextTask(ctx, time.Minute)
	if err != nil || claimed == nil || claimed.ID != task.ID {
		t.Fatal("无法模拟已领取后中断", err)
	}
	if _, err := r.CreateGenerationRecovery(ctx, "app_demo", planID); err == nil || err.Error() != "APPLICATION_GENERATION_OPERATION_ACTIVE" {
		t.Fatal("正在执行恢复时仍可创建重复恢复", err)
	}
	if err := r.Store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := sqlite.Open(ctx, r.Config.DatabasePath, r.Config.RepositoryRoot)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	restarted := NewRuntime(r.Config, store)
	restarted.ApplicationRuntimeExecutor = &fakeApplicationRuntimeExecutor{snapshot: ApplicationRuntimeSnapshot{Availability: "available", Status: "running", CheckedAt: domain.Now()}}
	if err := store.ExpirePreviousWorkerLeases(ctx); err != nil {
		t.Fatal(err)
	}
	if result, err := restarted.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
		t.Fatal("新 Worker 未接管原操作", result, err)
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, got := range state.Tasks {
		if got.ID == task.ID && (got.Status != "succeeded" || got.Attempt != 2) {
			t.Fatal("原恢复任务未保留身份并完成", got.Status, got.Attempt)
		}
	}
	plan := findObject(state.ReleasePlans, planID)
	previous := objectMapFromAny(objectMapFromAny(findObject(state.Applications, "app_demo")["deploymentGenerations"])["previous"])
	if plan["status"] != "succeeded" || plan["imageDigest"] != digest || previous["id"] != "retained" || reads.Load() != 1 {
		t.Fatal("恢复遗失发布事实、删除旧代或遗漏副本就绪核验")
	}
}
