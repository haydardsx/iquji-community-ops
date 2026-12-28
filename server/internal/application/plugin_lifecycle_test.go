package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestLegacyTasksRespectPackageChoiceAtQueueAndExecution(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	for _, tc := range []struct{ plugin, action string }{
		{"iquops-health", "install_monitoring_agent"},
		{"iquops-frps", "install_frps"},
		{"iquops-deploy", "install_jenkins"},
		{"iquops-cert", "verify_certificate"},
		{"iquops-tinyslb", "apply_gateway_route"},
		{"iquops-tinyslb", "delete_gateway_route"},
	} {
		t.Run(tc.plugin, func(t *testing.T) {
			task := newTask(tc.action, "server", "node", "主机", nil)
			state := domain.EmptyState()
			state.Tasks = []domain.Task{task}
			if err := checkPackageChange(state, domain.Task{Action: "disable_plugin_package", TargetID: tc.plugin + "@1.0.0"}); err == nil || err.Error() != "PLUGIN_PACKAGE_IN_USE" {
				t.Fatal("旧动作仍在等待确认时允许停用", err)
			}
			for _, choice := range []string{"disabled", "removed"} {
				state.Tasks = nil
				state.PluginChoices = map[string]string{tc.plugin: choice}
				if err := enqueueTaskRequest(ctx, &state, &task); err == nil || err.Error() != "PLUGIN_PACKAGE_NOT_FOUND" || len(state.Tasks) != 0 {
					t.Fatal("已停用业务仍可排队", err)
				}
				if err := store.MutateState(ctx, func(s *domain.State) error { s.PluginChoices = state.PluginChoices; return nil }); err != nil {
					t.Fatal(err)
				}
				if _, err := r.executeWorkerTask(ctx, task); err == nil || err.Error() != "PLUGIN_PACKAGE_NOT_FOUND" {
					t.Fatal("旧任务仍可执行", err)
				}
				if operationPluginSelectable(state, tc.plugin) {
					t.Fatal("操作记录指向不可用的插件")
				}
			}
		})
	}
}

func TestMonitoringRevocationDropsInFlightAndIncomingReports(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	const server = "srv_gateway"
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.MonitoringAgents = []domain.Object{{"id": "agent", "serverId": server, "pluginInstanceId": "monitor", "status": "online"}}
		s.PluginInstances = []domain.Object{{"id": "monitor", "pluginId": "iquops-health", "packageId": "iquops-health@1.0.0", "serverId": server, "status": "running", "permissions": []string{}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	token, err := r.claimMonitoringPoll(ctx, server)
	if err != nil || token == "" {
		t.Fatal("有效授权未能采集", err)
	}
	if err = store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances[0]["requiresReauthorization"] = true
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	report := domain.Object{"serverId": server, "pluginInstanceId": "other", "sampledAt": domain.Now(), "samples": []domain.Object{{"targetKind": "server"}}}
	if err = r.finishMonitoringPoll(ctx, server, token, monitoringCollection{Report: report}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = r.AcceptMonitoringReport(ctx, report); err == nil {
		t.Fatal("撤权后仍可上报")
	}
	if err = store.MutateState(ctx, func(s *domain.State) error {
		if len(s.MetricSamples) != 0 || s.MonitoringAgents[0]["pluginInstanceId"] != "monitor" {
			t.Fatal("撤权后仍写入了采集数据或改变归属")
		}
		clearMonitoringPoll(s.MonitoringAgents[0])
		delete(s.PluginInstances[0], "requiresReauthorization")
		s.PluginInstances[0]["status"] = "stopped"
		return applyPackageChoice(s, domain.Task{Action: "disable_plugin_package", TargetID: "iquops-health@1.0.0"})
	}); err != nil {
		t.Fatal(err)
	}
	if token, err = r.claimMonitoringPoll(ctx, server); err != nil || token != "" {
		t.Fatal("已停用的监控仍可取得租约", err)
	}
	if _, err = r.UpsertMonitoringAgent(ctx, report, "online"); err == nil {
		t.Fatal("停用后仍接受心跳")
	}
	if err = r.applyServerRuntimeProbe(ctx, server, domain.Object{"checkedAt": domain.Now(), "metrics": domain.Object{"ssh": true, "agent": true}, "monitoringReport": report}); err != nil {
		t.Fatal(err)
	}
	s, _ := store.LoadState(ctx)
	if len(s.MetricSamples) != 0 || s.MonitoringAgents[0]["pluginInstanceId"] != "monitor" {
		t.Fatal("后台探测绕过停用")
	}
}

func TestQueuedPluginGrantRevisionRejectsChangedBindingAndStaleConfiguration(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	m, _ := pluginManifest(pkg)
	m.HostCapabilities = []plugins.HostCapability{{Name: "source", Kind: "asset-read", Permission: "echo"}}
	pkg["manifest"] = pluginObject(m)
	original := plugins.HostBinding{Name: "source", AssetKind: "project", AssetID: "one", ObjectID: "target"}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Projects = []domain.Object{{"id": "one"}, {"id": "two"}}
		s.PluginPackages = []domain.Object{pkg}
		s.PluginInstances = []domain.Object{{"id": "echo", "serverId": "srv_gateway", "pluginId": m.ID, "packageId": pkg["id"], "status": "running", "permissions": []string{"echo"}, "config": domain.Object{}, "hostBindings": []plugins.HostBinding{original}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	var tasks []domain.Task
	for _, input := range []PluginOperationInput{
		{Action: "invoke_plugin_action", PluginAction: "echo", Arguments: domain.Object{"message": "示例"}},
		{Action: "start_plugin"},
		{Action: "configure_plugin", Permissions: []string{"echo"}, HostBindings: []plugins.HostBinding{original}},
	} {
		input.InstanceID = "echo"
		task, err := r.RequestPluginOperation(ctx, "srv_gateway", input)
		if err != nil {
			t.Fatal(err)
		}
		tasks = append(tasks, task)
	}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		next := original
		next.AssetID = "two"
		s.PluginInstances[0]["hostBindings"] = []plugins.HostBinding{next}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, task := range tasks {
		if _, err := r.executePluginTask(ctx, task); err == nil || err.Error() != "PLUGIN_PERMISSION_REQUIRED" {
			t.Fatal("绑定变化后仍执行旧操作", task.Action, err)
		}
	}
	if len(executor.inputs) != 0 {
		t.Fatal("绑定已变化，仍调用了执行器")
	}
}

func TestRestoredPluginCannotBypassReauthorizationByStopping(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	s := domain.EmptyState()
	s.PluginInstances = []domain.Object{{"id": "deploy", "serverId": "srv_gateway", "pluginId": "iquops-deploy", "packageId": "iquops-deploy@1.0.0", "version": "1.0.0", "permissions": []string{}, "config": domain.Object{}}}
	scopes := []domain.BackupScope{domain.BackupScopeServers}
	restored := backupPayloadState(domain.BuildBackupPayload(s, domain.BackupSchemaVersion, scopes, false), scopes, false)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = restored.PluginInstances
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	stop, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "stop_plugin", InstanceID: "deploy"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.executePluginTask(ctx, stop); err != nil {
		t.Fatal(err)
	}
	if _, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "start_plugin", InstanceID: "deploy"}); err == nil || err.Error() != "PLUGIN_PERMISSION_REQUIRED" {
		t.Fatal("停止操作绕过了恢复后的重新授权", err)
	}
}

func TestDisabledPackageCannotPrepareTunnelOrRevokeUnrelatedInstance(t *testing.T) {
	s := domain.EmptyState()
	s.PluginChoices = map[string]string{"iquops-frps": "disabled", "iquops-tinyslb": "removed"}
	s.Servers = []domain.Object{{"id": "node"}}
	s.PluginInstances = []domain.Object{{"id": "old", "pluginId": "iquops-frps", "packageId": "iquops-frps@1.0.0", "serverId": "node", "status": "stopped"}}
	if step, err := tunnelFrpsPreparation(s, "other", true); err == nil || err.Error() != "FRPS_PLUGIN_NOT_RUNNING" || step != nil {
		t.Fatal("准备隧道时隐式启用了停用包", err)
	}
	if err := validateFrpGatewayTarget(s, "node", "node", []domain.FrpTunnelMapping{{PublicDomain: "example.test"}}); err == nil {
		t.Fatal("同机隧道入口绕过已移除的网关")
	}
	if err := pluginRemovalGuard(s, domain.Object{"id": "independent", "pluginId": "iquops-health", "serverId": "node"}); err != nil {
		t.Fatal("已停用的无关插件阻断卸载", err)
	}
}

func TestRestorePreservesLocalReferencesAndRejectsDifferentPackageContent(t *testing.T) {
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "node", "publicHost": "192.0.2.1"}}
	s.PluginPackages = []domain.Object{pkg}
	s.PluginInstances = []domain.Object{{"id": "owner", "serverId": "node", "pluginId": "example-echo", "packageId": pkg["id"], "version": "1.0.0", "status": "running", "permissions": []string{"echo"}}}
	scopes := []domain.BackupScope{domain.BackupScopeServers}
	payload := domain.BuildBackupPayload(s, domain.BackupSchemaVersion, scopes, false)
	s.PluginInstances[0]["hostBindings"] = []domain.Object{{"name": "origin", "assetKind": "project", "assetId": "local", "objectId": "app"}}
	for range 2 {
		plan := buildRestoreObjectPlan(s, payload, scopes, "upload", t.TempDir())
		if err := applyRestoreObjectPlan(&s, plan, domain.RestoreConflictOverwriteSelected); err != nil {
			t.Fatal(err)
		}
		if len(blockingReferences(s, "project", "local")) != 1 || len(s.AssetReferences) != 1 || !pluginRequiresApproval(s.PluginInstances[0]) {
			t.Fatal("覆盖恢复清除了本机旧绑定、重复登记或复活了授权")
		}
	}
	payload.Servers.PluginPackages[0]["frontendHtml"] = "<h1>不同的页面</h1>"
	plan := buildRestoreObjectPlan(s, payload, scopes, "upload", t.TempDir())
	if err := applyRestoreObjectPlan(&s, plan, domain.RestoreConflictOverwriteSelected); err == nil || err.Error() != "PLUGIN_PACKAGE_VERSION_CONFLICT" {
		t.Fatal("覆盖恢复替换了同名同版本制品", err)
	}
}

func TestOfflineAssetReferencesBlockDeletionAndMigrationAtWrite(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Servers = []domain.Object{{"id": "host"}}
		s.Projects = []domain.Object{{"id": "empty"}, {"id": "current"}, {"id": "next"}}
		s.ApplicationAssets = []domain.Object{{"id": "app", "projectId": "current", "name": "应用"}}
		s.Domains = []domain.Object{{"id": "name", "name": "app.example.test"}}
		s.SecretAssets = []domain.Object{{"id": "key", "secretRef": "material"}}
		for kind, id := range map[string]string{"server": "host", "project": "empty", "application": "app", "domain": "name", "secret_asset": "key"} {
			s.AssetReferences = append(s.AssetReferences, domain.Object{"assetKind": kind, "assetId": id, "pluginId": "offline", "instanceId": "missing", "objectId": "target", "purpose": "origin", "policy": "block"})
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for collection, id := range map[string]string{"projects": "empty", "domains": "name", "servers": "host"} {
		if err := r.DeleteObject(ctx, collection, id); err == nil {
			t.Fatal("移除了有离线引用的资产", collection)
		}
	}
	if err := r.DeleteApplicationAsset(ctx, "app"); err == nil || err.Error() != "ASSET_REFERENCE_BLOCKED" {
		t.Fatal("移除了有离线引用的应用", err)
	}
	if _, err := r.SaveApplicationAsset(ctx, "app", domain.Object{"projectId": "next"}); err == nil || err.Error() != "ASSET_REFERENCE_BLOCKED" {
		t.Fatal("迁移了有离线引用的应用", err)
	}
	if err := r.DeleteSecretAsset(ctx, "key"); err == nil || err.Error() != "ASSET_REFERENCE_BLOCKED" {
		t.Fatal("移除了有离线引用的密钥", err)
	}
	s, err := store.LoadState(ctx)
	if err != nil || len(s.AssetReferences) != 5 || s.ApplicationAssets[0]["projectId"] != "current" || len(s.Servers) != 1 || len(s.Domains) != 1 || len(s.SecretAssets) != 1 {
		t.Fatal("阻断后发生部分写入", err)
	}
}

func TestCertificateVerificationRequiresCurrentInstanceGrant(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = []domain.Object{{"id": "signer", "pluginId": "iquops-cert", "serverId": "node", "status": "running", "permissions": []string{"certificate-request"}}}
		s.Domains = []domain.Object{{"id": "domain", "name": "app.example.test", "serverIds": []string{"node"}}}
		s.Certificates = []domain.Object{{"id": "cert", "resolverId": "resolver", "domains": []string{"app.example.test"}, "signingPluginInstanceId": "signer", "challengeType": "http-01", "issuer": "acme"}}
		gateway := domain.Object{"id": "gateway", "pluginId": "iquops-tinyslb", "serverId": "node", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "config": domain.Object{"driver": "traefik"}, "health": domain.Object{"status": "healthy"}}
		s.PluginInstances = append(s.PluginInstances, gateway)
		s.Servers = []domain.Object{{"id": "node", "tinyslbSocket": pluginRemoteRoot(gateway) + "/rpc/plugin.sock"}}
		s.Ingresses = []domain.Object{{"id": "ingress", "serverIds": []string{"node"}}}
		s.Resolvers = []domain.Object{{"id": "resolver", "ingressId": "ingress"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := r.CreateCertificateVerification(ctx, "cert")
	if err != nil {
		t.Fatal(err)
	}
	if err = store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances[0]["permissions"] = []string{}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.CreateCertificateVerification(ctx, "cert"); err == nil || err.Error() != "PLUGIN_PERMISSION_DENIED" {
		t.Fatal("旧签发入口未检查授权", err)
	}
	if _, err = r.executeWorkerTask(ctx, task); err == nil || err.Error() != "PLUGIN_PERMISSION_DENIED" {
		t.Fatal("旧签发任务撤权后仍执行", err)
	}
}

func TestPackageEnableCannotUndoLaterRemoval(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	const pkg = "iquops-deploy@1.0.0"
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginChoices = map[string]string{"iquops-deploy": "disabled"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := r.RemovePluginPackage(ctx, pkg)
	if err != nil || task.Status != "pending_confirmation" {
		t.Fatal("卸载没有独立确认", err)
	}
	if _, err = r.ChangePluginPackage(ctx, pkg, "enable"); err == nil || err.Error() != "PLUGIN_PACKAGE_IN_USE" {
		t.Fatal("待确认卸载与启用并发", err)
	}
	if _, err = r.executePluginTask(ctx, task); err != nil {
		t.Fatal(err)
	}
	s, _ := store.LoadState(ctx)
	stale := domain.Task{ID: task.ID, Action: "enable_plugin_package", TargetID: pkg, Payload: domain.Object{"expectedChoice": "disabled"}}
	if err = applyPackageChoice(&s, stale); err == nil || err.Error() != "PLUGIN_PACKAGE_STATE_CHANGED" || pluginPackage(s, pkg) != nil {
		t.Fatal("旧确认使已卸载的包恢复", err)
	}
}

func TestDisabledPluginHistoryKeepsOwnershipWithoutDeadLinks(t *testing.T) {
	state := domain.State{
		Servers:             []domain.Object{{"id": "host"}},
		Applications:        []domain.Object{{"id": "deployment", "parentApplicationId": "asset"}},
		GatewayRoutes:       []domain.GatewayRoute{{ID: "route", ServerID: "host", GatewayRouteInput: domain.GatewayRouteInput{ApplicationID: "asset"}}},
		Domains:             []domain.Object{{"id": "domain"}},
		Certificates:        []domain.Object{{"id": "cert"}},
		CertificateAccounts: []domain.Object{{"id": "account"}},
		FrpTunnels:          []domain.FrpTunnel{{ID: "tunnel", ServerID: "host"}},
		Tasks:               []domain.Task{{ID: "package", Payload: domain.Object{"pluginId": "iquops-cert"}}},
	}
	for _, tc := range []struct{ action, kind, id, plugin string }{
		{"restart_application", "application", "deployment", "iquops-deploy"},
		{"apply_gateway_route", "gateway_route", "route", "iquops-tinyslb"},
		{"apply_domain_redirect", "domain", "domain", "iquops-tinyslb"},
		{"verify_certificate", "certificate", "cert", "iquops-cert"},
		{"save_certificate_account", "certificate_account", "account", "iquops-cert"},
		{"start_frp_tunnel", "frp_tunnel", "tunnel", "iquops-frps"},
		{"install_monitoring_agent", "server", "host", "iquops-health"},
	} {
		run := domain.OperationRun{Action: tc.action, TargetKind: tc.kind, TargetID: tc.id}
		state.PluginChoices = nil
		if !operationScope(state, run).Reachable {
			t.Fatalf("%s 启用时无法定位", tc.action)
		}
		for _, choice := range []string{"disabled", "removed"} {
			state.PluginChoices = map[string]string{tc.plugin: choice}
			scope := operationScope(state, run)
			if scope.Reachable || scope.Navigation != "plugins" || !operationMatchesScope(scope, TaskQuery{PluginID: tc.plugin, TargetID: tc.id}) {
				t.Fatalf("%s %s 后历史应可检索且无失效入口：%+v", tc.action, choice, scope)
			}
		}
	}
	state.PluginChoices = map[string]string{"iquops-cert": "removed", "iquops-tinyslb": "disabled"}
	for _, run := range []domain.OperationRun{
		{ID: "package", Action: "remove_plugin_package", TargetKind: "plugin_package", TargetID: "iquops-cert@1.0.0"},
		{Action: "update_domains", TargetKind: "domains", TargetID: "domain"},
	} {
		if !operationScope(state, run).Reachable {
			t.Fatalf("随包插件不可用时核心入口也被关闭：%s", run.Action)
		}
	}
}
