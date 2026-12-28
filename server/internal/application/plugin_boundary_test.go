package application

import (
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestAssetBindingsSurviveOfflineOwnerAndReleaseOnlyOwnReferences(t *testing.T) {
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "host", "name": "主机", "sshUser": "operator", "secretAssetIds": []string{"key"}, "health": domain.Object{"metrics": domain.Object{"docker": true}}}}
	binding := plugins.HostBinding{Name: "origin", AssetKind: "server", AssetID: "host", ObjectID: "target"}
	m := plugins.Manifest{HostCapabilities: []plugins.HostCapability{{Name: "origin", Kind: "asset-read", Permission: "inspect"}}}
	if err := validatePluginHostBindings(s, m, []plugins.HostBinding{binding}, nil); err == nil {
		t.Fatal("未授权读取")
	}
	if err := validatePluginHostBindings(s, m, []plugins.HostBinding{binding}, []string{"inspect"}); err != nil {
		t.Fatal(err)
	}
	view := boundAsset(s, "server", "host")
	if len(view) != 2 || view["name"] != "主机" || boundAsset(s, "secret_asset", "key") != nil {
		t.Fatal("宿主泄露连接或密钥")
	}
	owner := domain.Object{"id": "one", "pluginId": "example"}
	other := domain.Object{"id": "two", "pluginId": "other"}
	for _, item := range []domain.Object{owner, owner, other} {
		replaceInstanceReferences(&s, item, []plugins.HostBinding{binding})
	}
	if len(s.AssetReferences) != 2 {
		t.Fatal("引用重复")
	}
	replaceInstanceReferences(&s, owner, nil)
	if err := checkAssetReferences(s, "server", "host"); err == nil || len(s.AssetReferences) != 1 || s.AssetReferences[0]["instanceId"] != "two" || !calculateServerReferenceImpact(s, "host").Blocked() {
		t.Fatal("离线引用未阻断或被其他插件释放")
	}
	replaceInstanceReferences(&s, other, nil)
	if err := checkAssetReferences(s, "server", "host"); err != nil {
		t.Fatal(err)
	}
}

func TestBackupRestoresRestrictionsWithoutPermissions(t *testing.T) {
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "host", "publicHost": "192.0.2.20"}}
	s.PluginChoices = map[string]string{"iquops-health": "disabled", "iquops-frps": "removed"}
	s.PluginInstances = []domain.Object{{"id": "instance", "serverId": "host", "pluginId": "example", "packageId": "example@1.0.0", "status": "running", "permissions": []string{"read"}, "hostBindings": []domain.Object{{"name": "context", "assetKind": "application", "assetId": "app", "objectId": "row"}}}}
	s.AssetReferences = []domain.Object{{"assetKind": "application", "assetId": "app", "pluginId": "offline", "instanceId": "other", "objectId": "history", "purpose": "source", "policy": "block"}}
	scopes := []domain.BackupScope{domain.BackupScopeServers}
	payload := domain.BuildBackupPayload(s, domain.BackupSchemaVersion, scopes, false)
	dest := domain.EmptyState()
	dest.PluginChoices = map[string]string{"iquops-health": "removed"}
	plan := buildRestoreObjectPlan(dest, payload, scopes, "upload", t.TempDir())
	if err := applyRestoreObjectPlan(&dest, plan, domain.RestoreConflictAbortOnConflict); err != nil {
		t.Fatal(err)
	}
	instance := dest.PluginInstances[0]
	if instance["status"] != "unverified" || len(objectStringSlice(instance["permissions"])) != 0 || len(pluginBindings(instance["hostBindings"])) != 0 || len(blockingReferences(dest, "application", "app")) != 2 {
		t.Fatal("恢复时复活了授权或丢失了占用")
	}
	if dest.PluginChoices["iquops-health"] != "removed" || dest.PluginChoices["iquops-frps"] != "removed" {
		t.Fatal("恢复覆盖了已撤销选择")
	}
	plan.assetMap = map[string]string{"app": "new-asset"}
	plan.idMap["app"] = "new-deployment"
	restorePluginRestrictions(&dest, plan)
	restorePluginRestrictions(&dest, plan)
	if len(blockingReferences(dest, "application", "new-asset")) != 1 || len(blockingReferences(dest, "application", "new-deployment")) != 0 {
		t.Fatal("部署与应用映射混淆或重复")
	}
}

func TestBundledPackageLifecycleAcrossReload(t *testing.T) {
	for _, pkg := range builtinPackages() {
		t.Run(stringValue(pkg["id"]), func(t *testing.T) {
			s := domain.EmptyState()
			id := stringValue(pkg["id"])
			plugin := stringValue(objectMapFromAny(pkg["manifest"])["id"])
			task := domain.Task{Action: "disable_plugin_package", TargetID: id}
			instance := domain.Object{"id": "one", "packageId": id, "pluginId": plugin, "status": "running", "serverId": "node"}
			s.PluginInstances = []domain.Object{instance}
			if err := applyPackageChoice(&s, task); err == nil {
				t.Fatal("运行中允许停用")
			}
			instance["status"] = "stopped"
			if err := applyPackageChoice(&s, task); err != nil {
				t.Fatal(err)
			}
			reload := func() {
				raw, _ := json.Marshal(s)
				var err error
				s, err = domain.NormalizeState(raw)
				if err != nil || pluginPackage(s, id) != nil {
					t.Fatal("重载后恢复了被移除的包", err)
				}
			}
			reload()
			task.Action = "remove_plugin_package"
			if err := applyPackageChoice(&s, task); err == nil {
				t.Fatal("删除了仍有实例的包")
			}
			s.PluginInstances = nil
			if err := applyPackageChoice(&s, task); err != nil {
				t.Fatal(err)
			}
			reload()
			task.Action = "enable_plugin_package"
			if err := applyPackageChoice(&s, task); err != nil || pluginPackage(s, id) == nil || len(s.PluginInstances) != 0 {
				t.Fatal("重新注册失败或恢复了实例授权", err)
			}
		})
	}
}

func TestMissingTemplateProviderAndExtraGrantsDoNotQueue(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	input.PluginBindings = []domain.Object{{"pluginId": "iquops-deploy", "serverId": "server_one", "permissions": []string{"deployment-adopt"}}}
	if _, err := r.PreviewTemplateInstall(ctx, "image-example", input); err == nil || err.Error() != "PLUGIN_PERMISSION_INVALID" {
		t.Fatal("额外绑定扩大模板授权", err)
	}
	input.PluginBindings = nil
	if err := r.Store.MutateState(ctx, func(s *domain.State) error { delete(s.ApplicationTemplates[0], "plugins"); return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := r.PreviewTemplateInstall(ctx, "image-example", input); err == nil || err.Error() != "APPLICATION_TEMPLATE_PROVIDER_REQUIRED" {
		t.Fatal("未声明提供者仍能执行", err)
	}
	s, _ := r.Store.LoadState(ctx)
	if len(s.Tasks)+len(s.PluginInstances)+len(s.Applications) != 0 {
		t.Fatal("缺少依赖时生成了任务或业务数据")
	}
}

func TestProjectTreeKeepsOneAssetAndDistinctDeployments(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Projects = []domain.Object{{"id": "project"}}
		s.ApplicationAssets = []domain.Object{{"id": "app", "projectId": "project", "name": "示例", "deployments": []string{"old"}, "deploymentCount": 2}}
		for _, id := range []string{"blue", "green"} {
			s.Applications = append(s.Applications, domain.Object{"id": id, "deploymentName": id, "parentApplicationId": "app", "projectId": "project", "status": "running"})
		}
		s.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "blue", "buildServerId": "builder", "services": []domain.Object{{"serverId": "candidate"}}}}
		s.ApplicationInstances = []domain.Object{{"id": "unit", "serverId": "observed", "applicationId": "blue"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	assets, err := r.ProjectAssetWorkspace(ctx, "project")
	if err != nil || len(assets) != 2 || len(objectSlice(assets["applications"])) != 1 || len(objectSlice(assets["applications"])[0]) != 3 {
		t.Fatal("资产工作区混入业务字段", err)
	}
	tree, err := r.Workspace(ctx, "project", "")
	if err != nil || len(objectSlice(tree["applications"])) != 1 || objectSlice(tree["applications"])[0]["id"] != "app" || len(objectSlice(tree["applicationInstances"])) != 1 || objectSlice(tree["applicationInstances"])[0]["serverId"] != "observed" {
		t.Fatal("候选主机被当作运行实例或部署身份混淆")
	}
	if _, err := r.ResolveDeployment(ctx, "app", ""); err == nil {
		t.Fatal("多部署隐式选中")
	}
	for _, id := range []string{"blue", "green"} {
		if got, err := r.ResolveDeployment(ctx, "app", id); err != nil || got != id {
			t.Fatal("无法定位部署", err)
		}
	}
}

func TestThirdPartyTemplateUsesBoundActionAndNoBuiltinRelease(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	pkg := pluginTestPackage("1.0.0", []string{"execute", "inspect"})
	m, _ := pluginManifest(pkg)
	m.Capabilities = []string{"application-deployment"}
	m.TemplateAction = "publish"
	m.Workspace = &plugins.Workspace{Title: "示例发布"}
	m.HostCapabilities = []plugins.HostCapability{{Name: "origin", Kind: "asset-read", Permission: "inspect"}}
	m.Actions = []plugins.Action{{ID: "publish", Title: "发布", ControlID: "plugin.example-echo.publish", Permission: "execute", InputSchema: json.RawMessage(`{"type":"object","required":["applicationId","deploymentId","name"],"properties":{"applicationId":{"type":"string"},"deploymentId":{"type":"string"},"name":{"type":"string"}},"additionalProperties":false}`)}}
	pkg["manifest"] = pluginObject(m)
	bindings := []domain.Object{{"name": "origin", "assetKind": "application", "assetId": "asset_one", "objectId": "target"}}
	if err := r.Store.UpsertSecretMaterial(ctx, "secret-ssh", "测试材料"); err != nil {
		t.Fatal(err)
	}
	if err := r.Store.MutateState(ctx, func(s *domain.State) error {
		s.Servers[0]["secretAssetIds"] = []string{"key"}
		s.SecretAssets = []domain.Object{{"id": "key", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "secret-ssh"}}
		s.PluginPackages = []domain.Object{pkg}
		s.PluginChoices = map[string]string{"iquops-deploy": "removed"}
		s.PluginInstances = []domain.Object{{"id": "installed", "pluginId": m.ID, "packageId": pkg["id"], "serverId": "server_one", "version": m.Version, "permissions": m.Permissions, "hostBindings": bindings, "status": "running", "config": domain.Object{}}}
		s.ApplicationTemplates[0]["plugins"] = []domain.Object{{"pluginId": m.ID, "role": "runtime", "version": m.Version, "action": m.TemplateAction, "permissions": m.Permissions}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	preview, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal("外部模板预览失败", err)
	}
	input.Revision = stringValue(preview["revision"])
	task, err := r.RequestTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r.executeTemplateInstall(ctx, task); err != nil {
		t.Fatal(err)
	}
	s, _ := r.Store.LoadState(ctx)
	if len(executor.inputs) != 1 || len(s.ReleasePlans) != 0 || len(s.Applications) != 0 {
		t.Fatal("没有使用声明的提供者")
	}
	called := executor.inputs[0]
	if called.PluginAction != "publish" || called.HostPolicy.Assets["origin"]["id"] != "asset_one" || len(called.Arguments) != 3 || called.Arguments["applicationId"] != "asset_one" {
		t.Fatal("提供者获得的目标不正确")
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error { s.PluginInstances[0]["permissions"] = []string{}; return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err = r.executeTemplateInstall(ctx, task); err == nil || len(executor.inputs) != 1 {
		t.Fatal("撤权后执行了模板")
	}
}
