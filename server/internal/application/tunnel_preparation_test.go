package application

import (
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestTunnelPreparationRequiresExplicitApprovalAndReusesRequest(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	r.FrpExecutor = &fakeFrpExecutor{}
	r.FrpsRuntimeExecutor = &testFrpsPluginExecutor{}
	probe := r.ServerRuntimeExecutor.(*fakeServerRuntimeExecutor)
	metrics := domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmControlAvailable": true, "frps": false, "frpsStatus": "missing"}
	probe.probeResult = domain.Object{"metrics": metrics}
	input := tunnelRequest(openLocalTCPPort(t))
	preview, err := r.PreviewFrpTunnel(ctx, input)
	if err != nil || processDecisionAllowed(preview["process"]) {
		t.Fatal("缺失实例必须明确补齐", err)
	}
	input.PrepareFrps = true
	preview, err = r.PreviewFrpTunnel(ctx, input)
	if err != nil || !processDecisionAllowed(preview["process"]) || objectMapFromAny(preview["tunnelPreview"])["prepareFrps"] != true {
		t.Fatal("显式补齐未纳入预检", err, preview)
	}
	ctx = WithTaskRequest(ctx, "tunnel-preparation-example", "same-input")
	first, err := r.CreateFrpTunnel(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	second, err := r.CreateFrpTunnel(ctx, input)
	if err != nil {
		t.Fatal("同键重试被自己的运行阻挡", err)
	}
	if objectMapFromAny(first["task"])["id"] != objectMapFromAny(second["task"])["id"] {
		t.Fatal("重复创建")
	}
	state, _ := store.LoadState(ctx)
	if len(state.Tasks) != 1 || len(state.PluginInstances) != 0 || len(state.FrpTunnelRuns) != 1 {
		t.Fatal("确认前创建了远端实例或重复运行")
	}
	task := state.Tasks[0]
	if len(objectMapFromAny(task.Payload["prepareFrps"])) == 0 {
		t.Fatal("未冻结安装声明")
	}
	if !domain.TaskLocksConflict(task.QueueResources, []domain.TaskResourceLock{{Key: "server:srv_gateway", Exclusive: false}}) {
		t.Fatal("准备步骤未持有维护锁")
	}
	probe.probeErr = errors.New("SSH_CONNECTION_FAILED")
	if err = r.prepareTunnelFrps(ctx, task); err == nil {
		t.Fatal("依赖探测失败未阻断安装")
	}
	state, _ = store.LoadState(ctx)
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["status"] != "failed" || state.PluginInstances[0]["failedInstallOperationId"] != task.ID {
		t.Fatal("失败步骤未保留原安装身份")
	}
	probe.probeErr = nil
	metrics["frps"], metrics["frpsStatus"], metrics["frpsManagedPresent"] = true, "installed", true
	if err = r.prepareTunnelFrps(ctx, task); err != nil {
		t.Fatal("同一父任务未能恢复失败的安装步骤", err)
	}
	if err = r.prepareTunnelFrps(ctx, task); err != nil {
		t.Fatal("重复步骤未恢复已完成实例", err)
	}
	state, _ = store.LoadState(ctx)
	if len(state.PluginInstances) != 1 || state.PluginInstances[0]["status"] != "running" || r.FrpsRuntimeExecutor.(*testFrpsPluginExecutor).installs != 1 {
		t.Fatal("准备步骤重复安装")
	}
}

func TestTunnelPreparationWorksWithoutSwarmAndDoesNotEnableStoppedInstance(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	r.FrpExecutor = &fakeFrpExecutor{}
	probe := r.ServerRuntimeExecutor.(*fakeServerRuntimeExecutor)
	probe.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "frpsStatus": "missing", "swarm": false}}
	input := tunnelRequest(openLocalTCPPort(t))
	input.PrepareFrps = true
	preview, err := r.PreviewFrpTunnel(ctx, input)
	if err != nil || !processDecisionAllowed(preview["process"]) {
		t.Fatal("Docker 已就绪时，FRPS 安装预检不应要求 Swarm", err, preview)
	}
	if err = store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = append(s.PluginInstances, domain.Object{"id": "stopped", "serverId": "srv_gateway", "pluginId": "iquops-frps", "status": "stopped"})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	if _, err = tunnelFrpsPreparation(state, "srv_gateway", true); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatal("补齐流程不能启用停止实例", err)
	}
}
