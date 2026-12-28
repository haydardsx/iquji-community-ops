package application

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

type monitoringPluginTestExecutor struct {
	fakeServerRuntimeExecutor
	status                      string
	probes                      int
	installs, changes, removals int
}

func (e *monitoringPluginTestExecutor) result(in ServerRuntimeExecutionInput) domain.Object {
	result := domain.Object{"agent": domain.Object{"serverId": in.Server["id"], "version": "linux-amd64", "protocolVersion": 1, "status": e.status}, "metrics": domain.Object{"ssh": true, "agent": e.status == "online"}, "checkedAt": domain.Now()}
	if e.status == "online" {
		result["monitoringReport"] = domain.Object{"serverId": in.Server["id"], "sampledAt": domain.Now()}
	}
	return result
}
func (e *monitoringPluginTestExecutor) ProbeMonitoringAgent(_ context.Context, in ServerRuntimeExecutionInput) (domain.Object, error) {
	e.probes++
	return e.result(in), nil
}
func (e *monitoringPluginTestExecutor) SetMonitoringAgentRunning(_ context.Context, in ServerRuntimeExecutionInput, running bool) (domain.Object, error) {
	e.changes++
	e.status = "stopped"
	if running {
		e.status = "online"
	}
	return e.result(in), nil
}
func (e *monitoringPluginTestExecutor) InstallMonitoringAgent(_ context.Context, in ServerRuntimeExecutionInput) (domain.Object, error) {
	e.installs++
	e.status = "online"
	return e.result(in), nil
}
func (e *monitoringPluginTestExecutor) UninstallMonitoringAgent(_ context.Context, in ServerRuntimeExecutionInput) (domain.Object, error) {
	e.removals++
	e.status = "not_installed"
	return e.result(in), nil
}

func TestMonitoringPluginOwnsAgentWithoutDockerOrGateway(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &monitoringPluginTestExecutor{status: "not_installed"}
	executor.probeErr = errors.New("禁止探测共享容器环境")
	r.ServerRuntimeExecutor = executor
	install, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-health@1.0.0", Permissions: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	if install.Status != "pending_confirmation" {
		t.Fatal("监控安装绕过确认")
	}
	if _, err = r.executePluginTask(ctx, install); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	instance := state.PluginInstances[0]
	id := stringValue(instance["id"])
	agentID := state.MonitoringAgents[0]["id"]
	if executor.probes != 1 || executor.installs != 1 || !monitoringPluginBound(state, instance) || objectMapFromAny(instance["health"])["runtimeKind"] != monitoringPluginRuntime {
		t.Fatal("Agent未绑定到真实插件实例", instance)
	}
	if dependencies := pluginEnvironmentBindings(state, instance); len(dependencies) != 0 {
		t.Fatal("监控实例依赖容器环境", dependencies)
	}
	if _, err = r.CreateTask(ctx, "uninstall_monitoring_agent", "server", "srv_gateway", "监控", nil); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("原Agent入口绕过插件引用", err)
	}
	stop, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "stop_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, stop); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["status"] != "stopped" || state.MonitoringAgents[0]["status"] != "stopped" || state.MonitoringAgents[0]["id"] != agentID || !monitoringPluginBound(state, state.PluginInstances[0]) || monitoringAgentInstalled(state.MonitoringAgents[0]) {
		t.Fatal("停止状态未同步，后台会继续采集")
	}
	start, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "start_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, start); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if state.PluginInstances[0]["id"] != id || executor.installs != 1 {
		t.Fatal("启动重建了实例或重装Agent")
	}
	remove, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "uninstall_plugin", InstanceID: id})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, remove); err != nil {
		t.Fatal(err)
	}
	if executor.removals != 1 {
		t.Fatal("插件卸载没有移除所属Agent")
	}
}

func TestEnableMonitoringReusesVerifiedAgentWithoutReinstall(t *testing.T) {
	for _, fixture := range []struct {
		name             string
		status           string
		wantInstallCount int
		wantChangeCount  int
		wantAgentID      string
	}{
		{name: "已有 Agent", status: "online", wantAgentID: "existing-agent"},
		{name: "已有停止的 Agent", status: "stopped", wantChangeCount: 1, wantAgentID: "existing-agent"},
		{name: "缺少 Agent", status: "not_installed", wantInstallCount: 1},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			executor := &monitoringPluginTestExecutor{status: fixture.status}
			r.ServerRuntimeExecutor = executor
			if fixture.wantAgentID != "" {
				if err := store.MutateState(ctx, func(state *domain.State) error {
					state.MonitoringAgents = []domain.Object{{"id": fixture.wantAgentID, "serverId": "srv_gateway", "status": "online", "version": "linux-amd64"}}
					return nil
				}); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := r.executeInstallMonitoringAgent(ctx, domain.Task{ID: "enable-monitoring", TargetID: "srv_gateway"}); err != nil {
				t.Fatal(err)
			}
			state, err := store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if executor.probes != 1 || executor.installs != fixture.wantInstallCount || executor.changes != fixture.wantChangeCount {
				t.Fatalf("启用前未正确探测或重复安装，探测 %d 次，安装 %d 次，启停 %d 次", executor.probes, executor.installs, executor.changes)
			}
			if got := stringValue(state.MonitoringAgents[0]["id"]); got != fixture.wantAgentID && fixture.wantAgentID != "" {
				t.Fatalf("已有 Agent 身份被替换，得到 %q", got)
			}
			if stringValue(state.MonitoringAgents[0]["status"]) != "online" {
				t.Fatal("启用监控后 Agent 未处于在线状态")
			}
		})
	}
}

func TestEnableMonitoringAdoptsRemoteAgentWithoutRebindingHistory(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &monitoringPluginTestExecutor{status: "online"}
	r.ServerRuntimeExecutor = executor
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.MonitoringAgents = []domain.Object{{"id": "historical-agent", "serverId": "old-server", "status": "offline"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-health@1.0.0", Permissions: []string{}})
	if err != nil || task.Status != "pending_confirmation" {
		t.Fatal("启用监控需要确认", err)
	}
	if _, err := r.executePluginTask(ctx, task); err != nil {
		t.Fatal(err)
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if executor.probes != 1 || executor.installs != 0 || executor.changes != 0 {
		t.Fatal("接管运行中的 Agent 不应重新安装或启停服务")
	}
	old := findObject(state.MonitoringAgents, "historical-agent")
	current := findObjectBy(state.MonitoringAgents, "serverId", "srv_gateway")
	if len(state.MonitoringAgents) != 2 || old["serverId"] != "old-server" || old["status"] != "offline" || stringValue(old["pluginInstanceId"]) != "" {
		t.Fatal("启用监控更改了历史 Agent 的归属或状态")
	}
	if current["status"] != "online" || current["pluginInstanceId"] != task.Payload["instanceId"] {
		t.Fatal("已有远端 Agent 未纳入当前插件实例")
	}
}

func TestEnableMonitoringRequiresVerifiedProbe(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{}
	task := domain.Task{ID: "enable-monitoring", TargetID: "srv_gateway"}
	if _, err := r.executeInstallMonitoringAgent(ctx, task); err == nil || err.Error() != "SERVER_RUNTIME_EXECUTOR_NOT_CONFIGURED" {
		t.Fatal("缺少探测能力时不应尝试安装", err)
	}

	executor := &monitoringPluginTestExecutor{status: "unknown"}
	r.ServerRuntimeExecutor = executor
	if _, err := r.executeInstallMonitoringAgent(ctx, task); err == nil || err.Error() != "MONITORING_AGENT_SERVICE_PROBE_FAILED" {
		t.Fatal("未知状态不应当作未安装或已停止处理", err)
	}
	input := withServerRuntimeLogStep(ServerRuntimeExecutionInput{Server: domain.Object{"id": task.TargetID}})
	for _, status := range []string{"online", "stopped", "not_installed"} {
		probe := monitoringAgentProbeResult("another-server", nil, status, nil)
		if _, err := r.enableProbedMonitoringAgent(ctx, input, executor, probe); err == nil || err.Error() != "MONITORING_AGENT_SERVER_MISMATCH" {
			t.Fatal("不应使用其他服务器的探测结果", status, err)
		}
	}
	if executor.installs != 0 || executor.changes != 0 {
		t.Fatal("未核验 Agent 时执行了安装或启停")
	}
}

func TestEnableMonitoringRejectsLegacyPathForPluginOwnedAgent(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &monitoringPluginTestExecutor{status: "online"}
	r.ServerRuntimeExecutor = executor
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{{"id": "health-instance", "serverId": "srv_gateway", "pluginId": "iquops-health"}}
		state.MonitoringAgents = []domain.Object{{"id": "owned-agent", "serverId": "srv_gateway", "pluginInstanceId": "health-instance", "status": "online"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.executeInstallMonitoringAgent(ctx, domain.Task{ID: "legacy-enable", TargetID: "srv_gateway"}); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("旧入口操作了已由插件实例管理的 Agent", err)
	}
	if executor.probes != 0 || executor.installs != 0 {
		t.Fatal("拒绝旧入口后仍访问了远端 Agent")
	}
}

func TestLegacyHealthInstanceAdoptsExistingAgentOnlyOnExplicitStart(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &monitoringPluginTestExecutor{status: "online"}
	r.ServerRuntimeExecutor = executor
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = []domain.Object{{"id": "legacy-health", "serverId": "srv_gateway", "pluginId": "iquops-health", "packageId": "iquops-health@1.0.0", "version": "1.0.0", "status": "running", "config": domain.Object{}, "permissions": []string{}}}
		s.MonitoringAgents = []domain.Object{{"id": "existing-agent", "serverId": "srv_gateway", "status": "online", "version": "linux-amd64"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	listed, err := r.PluginInstances(ctx, "srv_gateway")
	if err != nil {
		t.Fatal(err)
	}
	if objectMapFromAny(objectSlice(listed["items"])[0]["health"])["runtimeKind"] != "legacy-health" {
		t.Fatal("旧实例查询被伪装成已接管")
	}
	configure, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "configure_plugin", InstanceID: "legacy-health", Permissions: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, configure); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	if monitoringPluginBound(state, state.PluginInstances[0]) || executor.probes != 1 || executor.installs != 0 || executor.changes != 0 {
		t.Fatal("普通配置隐式接管")
	}
	start, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "start_plugin", InstanceID: "legacy-health"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, start); err != nil {
		t.Fatal(err)
	}
	state, _ = store.LoadState(ctx)
	if executor.probes != 2 || state.MonitoringAgents[0]["id"] != "existing-agent" || state.PluginInstances[0]["id"] != "legacy-health" || executor.installs != 0 || executor.removals != 0 {
		t.Fatal("接管未保留身份或擅自更改远端")
	}
	if objectMapFromAny(state.PluginInstances[0]["health"])["legacyServiceRetained"] != true {
		t.Fatal("未保留旧服务事实")
	}
	if _, err = r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "uninstall_plugin", InstanceID: "legacy-health"}); err == nil || err.Error() != "MONITORING_LEGACY_SERVICE_RETAINED" {
		t.Fatal("允许卸载仍登记旧协调服务的实例", err)
	}
	// 已确认的任务也必须重检，不能删除 Agent 后再丢失旧服务归属。
	remove := start
	remove.Action = "uninstall_plugin"
	if _, err = r.executePluginTask(ctx, remove); err == nil || err.Error() != "MONITORING_LEGACY_SERVICE_RETAINED" {
		t.Fatal("Worker 未阻止遗留服务失去归属", err)
	}
	state, _ = store.LoadState(ctx)
	if executor.removals != 0 || len(state.PluginInstances) != 1 || !monitoringPluginBound(state, state.PluginInstances[0]) {
		t.Fatal("卸载阻断后仍改变了 Agent 或实例归属")
	}
}

func TestMonitoringDependenciesAreIndependentAndConsumerReferencesBlockRemoval(t *testing.T) {
	var manifest plugins.Manifest
	for _, item := range plugins.Builtins() {
		if item.ID == "iquops-health" {
			manifest = item
		}
	}
	if len(manifest.Dependencies) != 0 || len(manifest.EnvironmentRequirements) != 0 || len(pluginEnvironmentRequirements(manifest)) != 0 {
		t.Fatal("监控仍依赖网关或容器")
	}
	// 已确认任务的依赖变化必须阻断，不能按来源绕过声明。
	manifest.Dependencies = []plugins.Dependency{{ID: "iquops-tinyslb", Version: "1.0.0"}}
	manifest.EnvironmentRequirements = []plugins.EnvironmentRequirement{{Capability: "container.runtime", MinimumVersion: "28.0.0"}}
	if err := pluginDependencies(domain.State{}, "server", manifest); err == nil || len(pluginEnvironmentRequirements(manifest)) != 1 {
		t.Fatal("忽略了显式依赖", err)
	}
	state := domain.State{Servers: []domain.Object{{"id": "server"}}, ApplicationDeploymentConfigs: []domain.Object{{"gatewayServerId": "server"}}}
	instance := domain.Object{"id": "health", "serverId": "server", "pluginId": "iquops-health", "packageId": "iquops-health@1.0.0"}
	if err := pluginRemovalGuard(state, instance); err != nil {
		t.Fatal("网关应用错误阻断独立监控", err)
	}
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	m, _ := pluginManifest(pkg)
	m.Dependencies = []plugins.Dependency{{ID: "iquops-health", Version: "1.0.0"}}
	pkg["manifest"] = pluginObject(m)
	state.PluginPackages = []domain.Object{pkg}
	state.PluginInstances = []domain.Object{instance, {"id": "consumer", "serverId": "server", "pluginId": m.ID, "packageId": pkg["id"]}}
	if err := pluginRemovalGuard(state, instance); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
		t.Fatal("监控消费者引用未保护", err)
	}
}

func TestMonitoringStoppedAgentRejectsOlderProbeAndCollection(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	collector := &fakeMonitoringCollector{}
	r.ServerRuntimeExecutor = collector
	startedAt := time.Now().Add(-time.Second).UTC().Format(time.RFC3339Nano)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.MonitoringAgents = []domain.Object{{"id": "retained-agent", "serverId": "srv_gateway", "pluginInstanceId": "monitor", "status": "stopped", "installedAt": startedAt, "lifecycleAt": domain.Now()}}
		// 原始主机快照仍显示健康，采集必须服从明确停止的 Agent 状态。
		findObject(s.Servers, "srv_gateway")["health"] = domain.Object{"metrics": domain.Object{"agent": true}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	result := domain.Object{"checkedAt": startedAt, "metrics": domain.Object{"agent": true, "ssh": true}, "monitoringReport": domain.Object{"serverId": "srv_gateway", "sampledAt": startedAt}}
	if err := r.applyServerRuntimeProbe(ctx, "srv_gateway", result); err != nil {
		t.Fatal(err)
	}
	if err := r.CollectMonitoringOnce(ctx); err != nil {
		t.Fatal(err)
	}
	s, _ := store.LoadState(ctx)
	if collector.calls.Load() != 0 || s.MonitoringAgents[0]["status"] != "stopped" || s.MonitoringAgents[0]["id"] != "retained-agent" || s.MonitoringAgents[0]["pluginInstanceId"] != "monitor" {
		t.Fatal("过期健康探测恢复了采集或改变了保留身份")
	}
}

func TestMonitoringTemplateRetainsExplicitIDWithoutGatewayDependency(t *testing.T) {
	state := domain.State{Servers: []domain.Object{{"id": "server"}}}
	template := domain.Object{"config": domain.Object{}, "plugins": []domain.Object{{"pluginId": "iquops-health", "version": "1.0.0", "role": "runtime", "permissions": []string{}}}}
	steps, err := templatePluginSteps(state, template, TemplateInstallInput{Roles: map[string]string{"runtime": "server"}})
	if err != nil {
		t.Fatal("独立监控模板要求Docker/Swarm", err)
	}
	found := false
	for _, step := range steps {
		if step["pluginId"] == "iquops-tinyslb" {
			t.Fatal("显式监控声明隐式安装网关")
		}
		if step["pluginId"] == "iquops-health" {
			found = true
		}
	}
	if !found {
		t.Fatal("旧显式插件标识未保留")
	}
}
