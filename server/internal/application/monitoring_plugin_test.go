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
	install, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-health@1.0.0", Permissions: []string{"status-read"}})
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
	if executor.installs != 1 || !monitoringPluginBound(state, instance) || objectMapFromAny(instance["health"])["runtimeKind"] != monitoringPluginRuntime {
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

func TestLegacyHealthInstanceAdoptsExistingAgentOnlyOnExplicitStart(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &monitoringPluginTestExecutor{status: "online"}
	r.ServerRuntimeExecutor = executor
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = []domain.Object{{"id": "legacy-health", "serverId": "srv_gateway", "pluginId": "iquops-health", "packageId": "iquops-health@1.0.0", "version": "1.0.0", "status": "running", "config": domain.Object{}, "permissions": []string{"status-read"}}}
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
	configure, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "configure_plugin", InstanceID: "legacy-health", Permissions: []string{"status-read"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, configure); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	if monitoringPluginBound(state, state.PluginInstances[0]) || executor.installs != 0 || executor.changes != 0 {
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
	if state.MonitoringAgents[0]["id"] != "existing-agent" || state.PluginInstances[0]["id"] != "legacy-health" || executor.installs != 0 || executor.removals != 0 {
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
	// 已确认的旧任务可能仍携带旧 manifest；执行独立 Agent 时不再要求这些依赖。
	manifest.Dependencies = []plugins.Dependency{{ID: "iquops-tinyslb", Version: "1.0.0"}}
	manifest.EnvironmentRequirements = []plugins.EnvironmentRequirement{{Capability: "container.runtime", MinimumVersion: "28.0.0"}}
	if err := pluginDependencies(domain.State{}, "server", manifest); err != nil || len(pluginEnvironmentRequirements(manifest)) != 0 {
		t.Fatal("旧快照仍要求共享容器或网关", err)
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
	template := domain.Object{"config": domain.Object{}, "plugins": []domain.Object{{"pluginId": "iquops-health", "version": "1.0.0", "role": "runtime", "permissions": []string{"status-read"}}}}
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
