package application

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type testFrpsPluginExecutor struct {
	testFrpsRuntimeExecutor
	stops   int
	stopErr error
}

func (f *testFrpsPluginExecutor) StopFrps(context.Context, ServerRuntimeExecutionInput) error {
	f.stops++
	return f.stopErr
}

func TestFrpsPluginLifecycleUsesIdleRuntimeAndReadsStatus(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &testFrpsPluginExecutor{}
	r.FrpsRuntimeExecutor = executor
	probe := r.ServerRuntimeExecutor.(*fakeServerRuntimeExecutor)
	probe.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false, "frps": true, "frpsStatus": "installed", "frpsManagedPresent": true, "frpsImage": "registry.example.test/frps@sha256:fixed", "frpsContainer": "iquops-frps-node-example"}}
	install, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-frps@1.0.0", Permissions: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, install); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	instance := state.PluginInstances[0]
	id := stringValue(instance["id"])
	if instance["status"] != "running" || objectMapFromAny(instance["health"])["idle"] != true {
		t.Fatalf("已安装的待机容器没有被识别为可用: %#v", instance)
	}
	invoke, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: id, PluginAction: "status"})
	if err != nil {
		t.Fatal(err)
	}
	probe.probeResult["metrics"].(domain.Object)["frpsStatus"] = "running"
	if _, err = r.executePluginTask(ctx, invoke); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if objectMapFromAny(state.PluginInstances[0]["health"])["idle"] != false {
		t.Fatal("status 动作未保存远端实际活跃状态")
	}
	probe.probeResult["metrics"].(domain.Object)["frpsStatus"] = "installed"
	stop, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "stop_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, stop); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["status"] != "stopped" || executor.installs != 1 || executor.stops != 1 || executor.uninstalls != 0 {
		t.Fatal("停止不应删除或重新安装服务")
	}
	configure, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "configure_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, configure); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["status"] != "stopped" {
		t.Fatal("空配置意外启用停止的实例")
	}
	start, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "start_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, start); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["status"] != "running" || executor.installs != 2 || executor.uninstalls != 0 {
		t.Fatal("重新启动必须复用原容器")
	}
}

func TestFrpsPluginRejectsActiveReferencesAndUnavailableUpgrade(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &testFrpsPluginExecutor{}
	r.FrpsRuntimeExecutor = executor
	manifest, err := pluginManifest(pluginPackage(domain.State{}, "iquops-frps@1.0.0"))
	if err != nil {
		t.Fatal(err)
	}
	in := PluginExecutionInput{Instance: domain.Object{"version": "1.0.0"}, Manifest: manifest}
	for _, status := range []domain.FrpTunnelStatus{domain.FrpTunnelStatusPendingConfirmation, domain.FrpTunnelStatusRunning, domain.FrpTunnelStatusCleanupRequired} {
		if err = store.MutateState(ctx, func(s *domain.State) error {
			s.FrpTunnelRuns = []domain.FrpTunnelRun{{ID: "run-example", ServerID: "srv_gateway", Status: status}}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		for _, action := range []string{"stop_plugin", "upgrade_plugin", "uninstall_plugin"} {
			if _, err = r.executeBuiltinPlugin(ctx, domain.Task{Action: action, TargetID: "srv_gateway"}, in); err == nil || err.Error() != "FRPS_UNINSTALL_BLOCKED_ACTIVE_TUNNEL" {
				t.Fatalf("%s / %s 未阻断活跃引用: %v", status, action, err)
			}
		}
	}
	if executor.stops+executor.installs+executor.uninstalls != 0 {
		t.Fatal("活跃引用保护在远端调用后才执行")
	}
	if err = store.MutateState(ctx, func(s *domain.State) error { s.FrpTunnelRuns = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	upgrade := domain.Task{Action: "upgrade_plugin", TargetID: "srv_gateway"}
	if _, err = r.executeBuiltinPlugin(ctx, upgrade, in); err == nil || err.Error() != "PLUGIN_VERSION_UNCHANGED" {
		t.Fatalf("同版升级必须明确拒绝: %v", err)
	}
	in.Manifest.Version = "2.0.0"
	if _, err = r.executeBuiltinPlugin(ctx, upgrade, in); err == nil || err.Error() != "FRPS_BUNDLED_UPGRADE_UNAVAILABLE" {
		t.Fatalf("无实际内置升级实现不能虚报完成: %v", err)
	}
}

func TestFrpsPluginStopRejectsRemoteReferencesAndFailedReadback(t *testing.T) {
	for _, container := range []managedFrpsContainer{
		{ID: "container", State: "running", RunID: "run-remote", TunnelID: "tunnel-remote"},
		{ID: "container", State: "running"},
	} {
		if err := frpsContainerIdleGuard(container); err == nil || err.Error() != "FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL" {
			t.Fatal("远端残留引用未阻断停止")
		}
	}
	if err := frpsContainerIdleGuard(managedFrpsContainer{ID: "container", State: "created"}); err != nil {
		t.Fatal(err)
	}
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &testFrpsPluginExecutor{stopErr: errors.New("FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL")}
	r.FrpsRuntimeExecutor = executor
	in := PluginExecutionInput{Manifest: plugins.Manifest{ID: "iquops-frps"}, Instance: domain.Object{"status": "running"}, Server: domain.Object{"id": "srv_gateway"}}
	if _, err := r.executeBuiltinPlugin(ctx, domain.Task{Action: "stop_plugin", TargetID: "srv_gateway"}, in); err == nil || err.Error() != executor.stopErr.Error() {
		t.Fatal("远端停止失败被忽略")
	}
	executor.stopErr = nil
	r.ServerRuntimeExecutor.(*fakeServerRuntimeExecutor).probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "frps": true, "frpsStatus": "running", "frpsManagedPresent": true}}
	if _, err := r.executeBuiltinPlugin(ctx, domain.Task{Action: "stop_plugin", TargetID: "srv_gateway"}, in); err == nil || err.Error() != "FRPS_PLUGIN_PROBE_FAILED" {
		t.Fatal("远端仍运行却声称已经停止")
	}
}

func TestFrpsPluginStoppedStateBlocksTunnelButAllowsCleanup(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = []domain.Object{{"id": "frps", "pluginId": "iquops-frps", "serverId": "srv_gateway", "status": "stopped"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	if err := frpsPluginTunnelGuard(domain.State{}, "srv_gateway"); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatal("缺少 FRPS 实例时必须阻止启动隧道")
	}
	if _, _, err := r.createFrpTunnelRun(ctx, &domain.FrpTunnel{ID: "tunnel", ServerID: "srv_gateway"}, true); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatalf("停止的插件仍可以创建隧道: %v", err)
	}
	run := domain.FrpTunnelRun{ID: "run", ServerID: "srv_gateway"}
	if _, err := r.frpTunnelExecutionInputFromState(ctx, state, run, domain.Task{}, true); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatal("Worker 未重检启停状态")
	}
	if _, err := r.frpTunnelExecutionInputFromState(ctx, state, run, domain.Task{}, false); err != nil {
		t.Fatalf("停止实例不能阻止遗留隧道清理: %v", err)
	}
}

func TestFrpsPluginManifestRejectsUnusedConfiguration(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	if _, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-frps@1.0.0", Config: domain.Object{"bindPort": 7000}}); err == nil || err.Error() != "PLUGIN_INPUT_INVALID" {
		t.Fatal("FRPS 不应接受未实施的插件配置参数")
	}
	manifest, err := pluginManifest(pluginPackage(domain.State{}, "iquops-frps@1.0.0"))
	if err != nil || len(manifest.Actions) != 1 || manifest.Actions[0].ControlID != "plugin.iquops-frps.status" {
		t.Fatal("FRPS 状态动作缺少 MCP 和界面共用的控件声明")
	}
	if len(manifest.EnvironmentRequirements) != 1 || manifest.EnvironmentRequirements[0].Capability != "container.runtime" {
		t.Fatal("FRPS 安装不应要求 Swarm 编排")
	}
}

func TestFrpsPluginAdoptsExistingContainerWithoutRemoteMutation(t *testing.T) {
	for _, state := range []string{"created", "running"} {
		t.Run(state, func(t *testing.T) {
			_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
				switch {
				case strings.HasPrefix(command, "docker version --format "):
					return "27.1.0", 0
				case strings.HasPrefix(command, "docker container ls "):
					return "container_example|iquops-frps-node-server", 0
				case strings.HasPrefix(command, "docker container inspect --format "):
					labels := `{"iquops.owner":"iquops","iquops.component":"frps","iquops.lifecycle":"persistent","iquops.serverId":"server"}`
					if state == "running" {
						labels = `{"iquops.owner":"iquops","iquops.component":"frps","iquops.lifecycle":"persistent","iquops.serverId":"server","iquops.tunnelRunId":"run_example","iquops.tunnelId":"tunnel_example"}`
					}
					return labels + "\n" + state + "\nregistry.example.test/frps:v1", 0
				case strings.HasPrefix(command, "docker info --format "):
					return "inactive|false|", 0
				default:
					t.Errorf("接管执行了修改远端的命令: %s", command)
					return "", 1
				}
			})
			e := NewSystemServerRuntimeExecutor()
			in := ServerRuntimeExecutionInput{Server: server, SSHKey: key}
			if err := e.InstallFrps(context.Background(), in, "unreadable-local-binary", "unused-image"); err != nil {
				t.Fatalf("既有容器接管失败: %v", err)
			}
			stopErr := e.StopFrps(context.Background(), in)
			if state == "created" && stopErr != nil || state == "running" && (stopErr == nil || stopErr.Error() != "FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL") {
				t.Fatalf("远端实际运行状态保护错误: %v", stopErr)
			}
		})
	}
}

func TestFrpsTunnelRejectsOtherServerAndPendingApproval(t *testing.T) {
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "target"}, {"id": "other"}}
	state.PluginInstances = []domain.Object{
		{"id": "remote", "pluginId": "iquops-frps", "serverId": "other", "status": "running"},
		{"id": "local", "pluginId": "iquops-frps", "serverId": "target", "status": "running", "requiresReauthorization": true},
	}
	if err := frpsPluginTunnelGuard(state, "target"); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatal("其他服务器的实例或未重新授权的实例不能运行隧道", err)
	}
	if _, err := tunnelFrpsPreparation(state, "target", true); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" {
		t.Fatal("显式安装不能覆盖待授权实例", err)
	}
}
