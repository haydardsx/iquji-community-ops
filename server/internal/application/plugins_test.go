package application

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func pluginTestPackage(version string, permissions []string) domain.Object {
	m := plugins.Manifest{ID: "example-echo", Name: "回声", Version: version, ProtocolVersion: 1, Image: "registry.example.com/plugin@sha256:" + strings.Repeat("a", 64), Capabilities: []string{"echo"}, EnvironmentRequirements: []plugins.EnvironmentRequirement{{Capability: "container.runtime"}, {Capability: "container.orchestration"}}, Permissions: permissions, Dependencies: []plugins.Dependency{}, ConfigSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`), Actions: []plugins.Action{{ID: "echo", Title: "回声", ControlID: "plugin.example-echo.echo", Permission: "echo", InputSchema: json.RawMessage(`{"type":"object","required":["message"],"properties":{"message":{"type":"string"}},"additionalProperties":false}`)}}, Reversible: true}
	return domain.Object{"id": m.ID + "@" + version, "manifest": pluginObject(m), "builtin": false, "digest": strings.Repeat("a", 64)}
}

func TestPluginHomeCardsReturnReadOnlySummariesWithoutTasks(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	executor := &fakeReadOnlyPluginSummaryExecutor{result: domain.Object{
		"status":  "warning",
		"summary": "有一个实例需要关注",
		"metric":  domain.Object{"value": "2", "label": "运行中项目"},
		"target":  domain.Object{"kind": "instance", "instanceId": "plugin-test"},
		"items":   []domain.Object{{"id": "item-one", "label": "项目状态", "secondary": "运行中"}},
	}}
	runtime.PluginExecutor = executor
	base, err := runtime.PluginHomeCards(ctx)
	if err != nil || base["total"] != 0 {
		t.Fatalf("未启用实例时不应调用插件摘要: %#v, %v", base, err)
	}
	pkg := pluginTestPackage("1.0.0", []string{"summary-read"})
	manifest, _ := pluginManifest(pkg)
	manifest.Permissions = []string{"summary-read"}
	manifest.Actions = []plugins.Action{{ID: "status", Title: "查询状态", ControlID: "plugin.example-echo.status", Permission: "summary-read", ReadOnly: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)}}
	manifest.HomeCards = []plugins.HomeCard{{ID: "summary", Title: "示例插件", DefaultSize: "small", Action: "status"}}
	pkg["manifest"] = pluginObject(manifest)
	if err = store.UpsertSecretMaterial(ctx, "secret-ssh", "测试 SSH 材料"); err != nil {
		t.Fatal(err)
	}
	if err = store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server-plugin", "name": "示例服务器", "secretAssetIds": []string{"ssh-asset"}}}
		state.SecretAssets = []domain.Object{{"id": "ssh-asset", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "secret-ssh"}}
		state.PluginPackages = []domain.Object{pkg}
		state.PluginInstances = []domain.Object{{"id": "plugin-test", "serverId": "server-plugin", "pluginId": "example-echo", "packageId": pkg["id"], "status": "running", "permissions": []string{"summary-read"}, "health": domain.Object{"status": "healthy"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	result, err := runtime.PluginHomeCards(ctx)
	if err != nil {
		t.Fatal(err)
	}
	items := result["items"].([]domain.Object)
	var external domain.Object
	for _, item := range items {
		if item["pluginId"] == "example-echo" {
			external = item
		}
	}
	if external == nil || external["status"] != "warning" || external["metric"].(domain.Object)["value"] != "2" || external["summary"] != "有一个实例需要关注" {
		t.Fatalf("缺少外部插件实例摘要: %#v", external)
	}
	if target := objectMapFromAny(external["target"]); target["page"] != "plugins" || objectMapFromAny(target["search"])["pluginId"] != "example-echo" {
		t.Fatalf("插件卡片跳转范围无效: %#v", target)
	}
	cardItems := objectSlice(external["items"])
	if len(cardItems) != 1 || objectMapFromAny(cardItems[0]["target"])["search"].(domain.Object)["instanceId"] != "plugin-test" {
		t.Fatalf("插件摘要条目未指向其所属工作区: %#v", cardItems)
	}
	if len(executor.inputs) != 1 || executor.inputs[0].Action != "invoke_plugin_action" || executor.inputs[0].PluginAction != "status" {
		t.Fatalf("首页未执行声明的只读 action: %#v", executor.inputs)
	}
	state, err := store.LoadState(ctx)
	if err != nil || len(state.Tasks) != 0 {
		t.Fatalf("首页读取不得创建任务: %v, %d", err, len(state.Tasks))
	}
}
func TestPluginOperationsCheckInstancePermissionsAndUpgrade(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	first, upgrade := pluginTestPackage("1.0.0", []string{"echo"}), pluginTestPackage("1.1.0", []string{"echo", "admin"})
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = append(state.Servers, domain.Object{"id": "server-plugin", "name": "示例服务器"})
		state.PluginPackages = []domain.Object{first, upgrade}
		state.PluginInstances = []domain.Object{{"id": "plugin-test", "serverId": "server-plugin", "pluginId": "example-echo", "packageId": first["id"], "version": "1.0.0", "status": "running", "permissions": []string{"echo"}, "config": domain.Object{}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name  string
		input PluginOperationInput
		want  string
	}{
		{"升级不扩权", PluginOperationInput{Action: "upgrade_plugin", InstanceID: "plugin-test", PackageID: stringValue(upgrade["id"]), Permissions: []string{"admin"}}, "PLUGIN_NEW_PERMISSION_REQUIRES_CONFIGURE"},
		{"配置不能隐式换版本", PluginOperationInput{Action: "configure_plugin", InstanceID: "plugin-test", PackageID: stringValue(upgrade["id"])}, "PLUGIN_PACKAGE_MISMATCH"},
		{"动作必须声明", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-test", PluginAction: "admin"}, "PLUGIN_ACTION_UNDECLARED"},
		{"参数必须符合 schema", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-test", PluginAction: "echo", Arguments: domain.Object{"message": 3}}, "PLUGIN_INPUT_INVALID"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := runtime.RequestPluginOperation(ctx, "server-plugin", tc.input)
			if err == nil || err.Error() != tc.want {
				t.Fatalf("得到 %v，预期 %s", err, tc.want)
			}
		})
	}
	task, err := runtime.RequestPluginOperation(ctx, "server-plugin", PluginOperationInput{Action: "invoke_plugin_action", InstanceID: "plugin-test", PluginAction: "echo", Arguments: domain.Object{"message": "hello"}})
	if err != nil {
		t.Fatal(err)
	}
	if task.TargetID != "server-plugin" || task.TargetKind != "server" || task.Payload["instanceId"] != "plugin-test" {
		t.Fatal("动作丢失目标作用域")
	}
	if err = store.MutateState(ctx, func(state *domain.State) error { state.PluginInstances[0]["permissions"] = []string{}; return nil }); err != nil {
		t.Fatal(err)
	}
	state, _ := store.LoadState(ctx)
	manifest, _ := pluginManifest(first)
	if err = validatePluginAction(manifest, state.PluginInstances[0], PluginOperationInput{PluginAction: "echo", Arguments: domain.Object{"message": "hello"}}); err == nil {
		t.Fatal("撤销授权后仍可执行")
	}
}
func TestPluginDependenciesPreventRemoval(t *testing.T) {
	first, dependent := pluginTestPackage("1.0.0", []string{"echo"}), pluginTestPackage("1.1.0", []string{"echo"})
	m, _ := pluginManifest(dependent)
	m.ID = "example-dependent"
	m.Actions[0].ControlID = "plugin.example-dependent.echo"
	m.Dependencies = []plugins.Dependency{{ID: "example-echo", Version: "1.0.0"}}
	dependent["manifest"] = pluginObject(m)
	dependent["id"] = "example-dependent@1.1.0"
	instance := domain.Object{"id": "plugin-base", "serverId": "server-test", "pluginId": "example-echo", "packageId": first["id"], "status": "running", "version": "1.0.0"}
	state := domain.State{PluginPackages: []domain.Object{first, dependent}, PluginInstances: []domain.Object{instance, {"id": "plugin-dep", "serverId": "server-test", "pluginId": m.ID, "packageId": dependent["id"], "status": "running"}}}
	if err := pluginDependencies(state, "server-test", m); err != nil {
		t.Fatal(err)
	}
	if err := pluginRemovalGuard(state, instance); err == nil {
		t.Fatal("被依赖实例可卸载")
	}
	if err := pluginDependencies(state, "another-server", m); err == nil {
		t.Fatal("跨实例服务器依赖被接受")
	}
}
func TestPluginBackupRestoresLogicalReferencesWithoutHealth(t *testing.T) {
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	pkg["frontendHtml"] = "<h1>示例</h1>"
	state := domain.EmptyState()
	state.Servers = []domain.Object{{"id": "server-plugin", "name": "示例服务器", "publicHost": "192.0.2.10"}}
	state.PluginPackages = []domain.Object{pkg}
	state.PluginInstances = []domain.Object{{"id": "plugin-one", "serverId": "server-plugin", "pluginId": "example-echo", "packageId": pkg["id"], "version": "1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "config": domain.Object{}, "permissions": []string{"echo"}}}
	payload := domain.BuildBackupPayload(state, domain.BackupSchemaVersion, []domain.BackupScope{domain.BackupScopeServers}, false)
	if err := validateArchivedPlugins(payload.Servers); err != nil {
		t.Fatal(err)
	}
	restored := backupPayloadState(payload, []domain.BackupScope{domain.BackupScopeServers}, false)
	if len(restored.PluginInstances) != 1 || restored.PluginInstances[0]["health"] != nil || restored.PluginInstances[0]["status"] != "unverified" || restored.PluginPackages[0]["frontendHtml"] != "<h1>示例</h1>" {
		t.Fatal("插件恢复混入运行状态或丢失包")
	}
}

func TestPluginInstallRetryUsesSameConfirmedIntent(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "server-plugin"}}
		state.PluginPackages = []domain.Object{pkg}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	ctx = WithTaskRequest(ctx, "plugin-retry", "plugin-snapshot")
	input := PluginOperationInput{Action: "install_plugin", PackageID: stringValue(pkg["id"]), Permissions: []string{"echo"}}
	first, err := runtime.RequestPluginOperation(ctx, "server-plugin", input)
	if err != nil {
		t.Fatal(err)
	}
	second, err := runtime.RequestPluginOperation(ctx, "server-plugin", input)
	if err != nil {
		t.Fatal(err)
	}
	if first.ID != second.ID || first.Payload["instanceId"] != second.Payload["instanceId"] || first.Status != "pending_confirmation" {
		t.Fatalf("重试必须保留同一待确认意图: %#v %#v", first, second)
	}
	if runtime.workerTaskHandlers()["install_plugin"] == nil {
		t.Fatal("插件Worker未接线")
	}
}

func TestPluginUpgradeCannotInvalidateDependentOrRebindCapability(t *testing.T) {
	first, dependent := pluginTestPackage("1.0.0", []string{"echo"}), pluginTestPackage("1.1.0", []string{"echo"})
	old, _ := pluginManifest(first)
	old.HostCapabilities = []plugins.HostCapability{{Name: "settings", Kind: "configuration", Permission: "echo", Schema: json.RawMessage(`{"type":"object"}`)}}
	first["manifest"] = pluginObject(old)
	next := old
	next.Version = "2.0.0"
	next.HostCapabilities = []plugins.HostCapability{{Name: "settings", Kind: "instance-query", Permission: "echo"}}
	instance := domain.Object{"id": "plugin-base", "serverId": "server-test", "pluginId": "example-echo", "packageId": first["id"]}
	state := domain.State{PluginPackages: []domain.Object{first}, PluginInstances: []domain.Object{instance}}
	if err := validatePluginUpgrade(state, instance, next, []plugins.HostBinding{{Name: "settings"}}); err == nil {
		t.Fatal("复用绑定名扩大了宿主能力")
	}
	m, _ := pluginManifest(dependent)
	m.ID = "example-dependent"
	m.Actions[0].ControlID = "plugin.example-dependent.echo"
	m.Dependencies = []plugins.Dependency{{ID: old.ID, Version: old.Version}}
	dependent["id"], dependent["manifest"] = "example-dependent@1.1.0", pluginObject(m)
	state.PluginPackages = append(state.PluginPackages, dependent)
	state.PluginInstances = append(state.PluginInstances, domain.Object{"id": "plugin-dependent", "serverId": "server-test", "packageId": dependent["id"]})
	if err := validatePluginUpgrade(state, instance, next, nil); err == nil || err.Error() != "PLUGIN_DEPENDENT_VERSION_CONFLICT" {
		t.Fatal("升级破坏了既有依赖", err)
	}
}

func TestPluginEmptyConfigurationRemainsJSONObject(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = append(state.Servers, domain.Object{"id": "server-empty-config"})
		state.PluginInstances = append(state.PluginInstances, domain.Object{"id": "legacy-failed", "serverId": "legacy-server", "status": "failed", "config": nil})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := runtime.RequestPluginOperation(ctx, "server-empty-config", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-deploy@1.0.0"})
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(task.Payload["config"])
	if err != nil || string(encoded) != "{}" {
		t.Fatalf("空配置必须写入对象，得到 %s", encoded)
	}
	response, err := runtime.PluginInstances(ctx, "legacy-server")
	if err != nil {
		t.Fatal(err)
	}
	encoded, err = json.Marshal(objectSlice(response["items"])[0]["config"])
	if err != nil || string(encoded) != "{}" {
		t.Fatal("历史 null 配置未转换为空对象")
	}
}
