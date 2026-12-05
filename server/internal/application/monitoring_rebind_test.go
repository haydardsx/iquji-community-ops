package application

import (
	"context"
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type rebindTestExecutor struct {
	fakeServerRuntimeExecutor
	previews, changes int
	beforeCommit      func()
	fail              bool
}

func (e *rebindTestExecutor) PreviewMonitoringAgentRebind(_ context.Context, in ServerRuntimeExecutionInput, oldID string) (domain.Object, error) {
	e.previews++
	return domain.Object{"oldServerId": oldID, "serverId": in.Server["id"], "fingerprint": in.Server["sshHostFingerprint"], "files": "fixture hashes", "wasRunning": true}, nil
}
func (e *rebindTestExecutor) RebindMonitoringAgent(ctx context.Context, in ServerRuntimeExecutionInput, cp domain.Object, _ string, save func(context.Context, domain.Object) error, commit func(context.Context, domain.Object) error) error {
	e.changes++
	cp["phase"] = "prepared"
	if err := save(ctx, cp); err != nil {
		return err
	}
	if e.beforeCommit != nil {
		e.beforeCommit()
	}
	if e.fail {
		return errors.New("MONITORING_REBIND_RECOVERY_REQUIRED")
	}
	return commit(ctx, domain.Object{"serverId": in.Server["id"], "sampledAt": domain.Now()})
}

func rebindRuntime(t *testing.T) (*Runtime, context.Context, *rebindTestExecutor) {
	t.Helper()
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	err := store.MutateState(ctx, func(s *domain.State) error {
		findObject(s.Servers, "srv_gateway")["sshHostFingerprint"] = "SHA256:fixture"
		s.MonitoringAgents = []domain.Object{{"id": "original_agent", "serverId": "old_server", "status": "offline", "installedAt": "2025-01-01T00:00:00Z", "createdAt": "2025-01-01T00:00:00Z"}, {"id": "placeholder", "serverId": "srv_gateway", "status": "not_installed"}}
		s.MetricSamples = []domain.Object{{"id": "sample", "serverId": "old_server", "targetKind": "server", "targetId": "old_server", "labels": domain.Object{"serverId": "old_server"}}}
		s.MetricAggregates = []domain.Object{{"id": "aggregate", "serverId": "old_server", "targetKind": "container", "targetId": "container_id"}}
		s.SwarmSnapshots = []domain.Object{{"id": "snapshot", "serverId": "old_server", "nodes": []domain.Object{{"id": "docker_node", "serverId": "old_server"}}}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	e := &rebindTestExecutor{}
	r.ServerRuntimeExecutor = e
	return r, ctx, e
}

func TestMonitoringRebindPreservesIdentityHistoryAndConfirmation(t *testing.T) {
	r, ctx, e := rebindRuntime(t)
	preview, err := r.PreviewMonitoringAgentRebind(ctx, "srv_gateway", "original_agent")
	if err != nil {
		t.Fatal(err)
	}
	s, _ := r.Store.LoadState(ctx)
	if len(s.Tasks) != 0 || e.changes != 0 {
		t.Fatal("预检产生了写任务")
	}
	input := MonitoringAgentRebindInput{SourceAgentID: "original_agent", Revision: stringValue(preview["revision"]), RequestKey: "rebind-one"}
	task, err := r.RequestMonitoringAgentRebind(ctx, "srv_gateway", input)
	if err != nil {
		t.Fatal(err)
	}
	if task.Status != "pending_confirmation" {
		t.Fatal("重绑定绕过确认")
	}
	again, err := r.RequestMonitoringAgentRebind(ctx, "srv_gateway", input)
	if err != nil || again.ID != task.ID {
		t.Fatal("重试未复用任务", err)
	}
	result, err := r.RunWorkerOnce(ctx)
	if err != nil || result.Processed != 0 || e.changes != 0 {
		t.Fatal("未确认任务被执行", err)
	}
	confirmAndRunTaskForTest(t, r, ctx, task.ID)
	s, _ = r.Store.LoadState(ctx)
	if len(s.MonitoringAgents) != 1 || s.MonitoringAgents[0]["id"] != "original_agent" || s.MonitoringAgents[0]["serverId"] != "srv_gateway" || s.MonitoringAgents[0]["installedAt"] != "2025-01-01T00:00:00Z" || s.MonitoringAgents[0]["createdAt"] != "2025-01-01T00:00:00Z" {
		t.Fatal("安装身份或时间丢失")
	}
	if s.MetricSamples[0]["targetId"] != "srv_gateway" || objectMapFromAny(s.MetricSamples[0]["labels"])["serverId"] != "srv_gateway" || s.MetricAggregates[0]["targetId"] != "container_id" || objectSlice(s.SwarmSnapshots[0]["nodes"])[0]["id"] != "docker_node" || objectSlice(s.SwarmSnapshots[0]["nodes"])[0]["serverId"] != "srv_gateway" {
		t.Fatal("历史映射不完整或修改了真实资源 ID")
	}
	if len(s.OperationRuns) != 1 || objectMapFromAny(findTask(s.Tasks, task.ID).Payload["monitoringRebind"])["phase"] != "committed" {
		t.Fatal("完成检查点未提交")
	}
}

func TestMonitoringRebindRejectsChangedOwnershipAndRevision(t *testing.T) {
	for _, scenario := range []string{"old_server", "target_agent", "owner", "revision"} {
		t.Run(scenario, func(t *testing.T) {
			r, ctx, e := rebindRuntime(t)
			p, err := r.PreviewMonitoringAgentRebind(ctx, "srv_gateway", "original_agent")
			if err != nil {
				t.Fatal(err)
			}
			_ = r.Store.MutateState(ctx, func(s *domain.State) error {
				switch scenario {
				case "old_server":
					s.Servers = append(s.Servers, domain.Object{"id": "old_server"})
				case "target_agent":
					s.MonitoringAgents[1]["status"] = "stopped"
				case "owner":
					s.MonitoringAgents[0]["pluginInstanceId"] = "other"
				case "revision":
					findObject(s.Servers, "srv_gateway")["sshHostFingerprint"] = "SHA256:changed"
				}
				return nil
			})
			_, err = r.RequestMonitoringAgentRebind(ctx, "srv_gateway", MonitoringAgentRebindInput{SourceAgentID: "original_agent", Revision: stringValue(p["revision"]), RequestKey: "test"})
			if err == nil || e.changes != 0 {
				t.Fatal("身份或修订变化仍被接受")
			}
		})
	}
}

func TestMonitoringRebindCheckpointBlocksCollectorAndConflictingTasks(t *testing.T) {
	r, ctx, e := rebindRuntime(t)
	p, _ := r.PreviewMonitoringAgentRebind(ctx, "srv_gateway", "original_agent")
	task, err := r.RequestMonitoringAgentRebind(ctx, "srv_gateway", MonitoringAgentRebindInput{SourceAgentID: "original_agent", Revision: stringValue(p["revision"]), RequestKey: "failed"})
	if err != nil {
		t.Fatal(err)
	}
	e.fail = true
	_, _ = r.ConfirmTask(ctx, task.ID)
	_, _ = r.RunWorkerOnce(ctx)
	s, _ := r.Store.LoadState(ctx)
	if !monitoringAgentOperationActive(s, "srv_gateway") || !monitoringAgentOperationActive(s, "old_server") {
		t.Fatal("未恢复事务释放了采集互斥")
	}
	candidate := domain.Task{ID: "other", Action: "install_monitoring_agent", TargetKind: "server", TargetID: "srv_gateway"}
	if blocker, _ := domain.TaskExternalBlocker(s, candidate); blocker != task.ID {
		t.Fatal("未恢复事务未保留资源锁")
	}
	retry, err := r.RequestMonitoringAgentRebind(ctx, "srv_gateway", MonitoringAgentRebindInput{SourceAgentID: "original_agent", Revision: stringValue(p["revision"]), RequestKey: "recover", RecoveryOperationID: task.ID})
	if err != nil {
		t.Fatal(err)
	}
	if blocker, _ := domain.TaskExternalBlocker(s, retry); blocker != "" {
		t.Fatal("显式恢复被自身旧事务阻断")
	}
	// 恢复自身再次失败后，后续恢复仍需接续同一远端事务，不被祖先任务永久阻断。
	_, _ = r.ConfirmTask(ctx, retry.ID)
	_, _ = r.RunWorkerOnce(ctx)
	retryAgain, retryErr := r.RequestMonitoringAgentRebind(ctx, "srv_gateway", MonitoringAgentRebindInput{SourceAgentID: "original_agent", Revision: stringValue(p["revision"]), RequestKey: "recover-again", RecoveryOperationID: retry.ID})
	if retryErr != nil {
		t.Fatal(retryErr)
	}
	s, _ = r.Store.LoadState(ctx)
	if blocker, _ := domain.TaskExternalBlocker(s, retryAgain); blocker != "" {
		t.Fatal("连续恢复被祖先事务阻断")
	}
	e.fail = false
	confirmAndRunTaskForTest(t, r, ctx, retryAgain.ID)
	s, _ = r.Store.LoadState(ctx)
	if objectMapFromAny(findTask(s.Tasks, task.ID).Payload["monitoringRebind"])["phase"] != "committed" {
		t.Fatal("旧事务检查点未一起完成")
	}
}
