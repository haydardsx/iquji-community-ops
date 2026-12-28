package application

import (
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 通过真实确认任务移除随包插件，备份与恢复之间逐项删除资产，避免原数据掩盖恢复遗漏。
func TestCoreAssetsCRUDAndEncryptedBackupWithoutPlugins(t *testing.T) {
	r, store, ctx := newBackupRestoreRuntime(t)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	confirm := func(task domain.Task, err error) {
		t.Helper()
		must(err)
		if task.Status != "pending_confirmation" {
			t.Fatalf("%s 未要求确认", task.Action)
		}
		confirmAndRunTaskForTest(t, r, ctx, task.ID)
		run, err := r.GetOperationRun(ctx, task.ID)
		must(err)
		if run["status"] != "succeeded" {
			t.Fatalf("%s 未完成，状态 %v，错误 %v", task.Action, run["status"], run["errorCode"])
		}
	}
	packages, err := r.PluginPackages(ctx)
	must(err)
	for _, pkg := range objectSlice(packages["items"]) {
		confirm(r.RemovePluginPackage(ctx, stringValue(pkg["id"])))
	}
	assertNoPlugins := func() {
		t.Helper()
		state := readState(t, ctx, r)
		for _, pkg := range builtinPackages() {
			if state.PluginChoices[packageChoiceKey(pkg)] != "removed" {
				t.Fatalf("随包插件 %s 恢复了可用状态", pkg["id"])
			}
		}
		cards, err := r.PluginHomeCards(ctx)
		must(err)
		if len(allPluginPackages(state))+len(state.PluginInstances)+len(objectSlice(cards["items"])) != 0 {
			t.Fatal("发现意外启用的插件或首页卡片")
		}
		if len(state.Applications)+len(state.ApplicationDeploymentConfigs)+len(state.ApplicationInstances)+len(state.GatewayRoutes)+len(state.MonitoringAgents)+len(state.Certificates) != 0 {
			t.Fatal("核心资料操作创建了业务对象")
		}
		for _, task := range state.Tasks {
			switch domain.TaskAction(task.Action) {
			case "remove_plugin_package", domain.TaskActionCreateSecretAsset, domain.TaskActionRestoreBackup:
			default:
				t.Fatalf("核心资料操作触发了额外任务 %s", task.Action)
			}
		}
	}
	assertNoPlugins()

	create := func(collection string, input domain.Object) string {
		t.Helper()
		obj, err := r.CreateObject(ctx, collection, SlugPrefix(collection), input)
		must(err)
		return stringValue(obj["id"])
	}
	projectID := create("projects", domain.Object{"name": "示例项目"})
	serverID := create("servers", domain.Object{"name": "示例主机", "publicHost": "192.0.2.12"})
	domainID := create("domains", domain.Object{"name": "app.example.test"})
	asset, err := r.SaveApplicationAsset(ctx, "", domain.Object{"projectId": projectID, "name": "示例应用"})
	must(err)
	appID := stringValue(asset["id"])
	key := seedSecretAsset(t, ctx, r, domain.Object{"assetType": "secret", "name": "示例密钥", "secretValue": validTestSSHPrivateKey})
	keyID, keyRef := stringValue(key["id"]), stringValue(key["secretRef"])
	_, err = r.UpdateServerSecretAssets(ctx, serverID, []string{keyID})
	must(err)
	const templateID = "example-catalog"
	catalog, err := r.ApplicationTemplates(ctx)
	must(err)
	template := findObject(objectSlice(catalog["items"]), "gitea")
	if template == nil {
		t.Fatal("插件移除后无法读取预置模板")
	}
	template["id"] = templateID
	must(r.SaveApplicationTemplate(ctx, templateID, template, true))

	_, err = r.UpdateObject(ctx, "projects", projectID, domain.Object{"name": "归档项目"})
	must(err)
	_, err = r.SaveApplicationAsset(ctx, appID, domain.Object{"name": "归档应用"})
	must(err)
	_, err = r.UpdateObject(ctx, "servers", serverID, domain.Object{"name": "归档主机"})
	must(err)
	_, err = r.UpdateObject(ctx, "domains", domainID, domain.Object{"name": "archive.example.test"})
	must(err)
	_, err = r.UpdateSecretAsset(ctx, keyID, domain.Object{"name": "归档密钥"})
	must(err)
	template["name"] = "归档模板"
	must(r.SaveApplicationTemplate(ctx, templateID, template, false))

	assertAssets := func() {
		t.Helper()
		assertNoPlugins()
		workspace, err := r.ProjectAssetWorkspace(ctx, projectID)
		must(err)
		if objectMapFromAny(workspace["project"])["name"] != "归档项目" || findObject(objectSlice(workspace["applications"]), appID)["name"] != "归档应用" {
			t.Fatal("项目或应用资料及归属未保留")
		}
		server, err := r.ServerResources(ctx, serverID)
		must(err)
		if server["name"] != "归档主机" || server["publicHost"] != "192.0.2.12" || !slices.Equal(objectStringSlice(server["secretAssetIds"]), []string{keyID}) {
			t.Fatal("服务器资料或密钥绑定未保留")
		}
		domains, err := r.ListObjects(ctx, "domainAssets")
		must(err)
		if findObject(objectSlice(domains["items"]), domainID)["name"] != "archive.example.test" {
			t.Fatal("域名资料未保留")
		}
		secrets, err := r.ListObjects(ctx, "secretAssets")
		must(err)
		secret := findObject(objectSlice(secrets["items"]), keyID)
		material, err := store.GetSecretMaterial(ctx, keyRef)
		must(err)
		if secret["name"] != "归档密钥" || secret["materialStatus"] != "available" || secret["secretValue"] != nil || material != validTestSSHPrivateKey {
			t.Fatal("密钥资料、脱敏或材料不符")
		}
		catalog, err := r.ApplicationTemplates(ctx)
		must(err)
		if !templateContentsEqual(template, findObject(objectSlice(catalog["items"]), templateID)) {
			t.Fatal("模板资料或提供者声明发生变化")
		}
	}
	assertAssets()
	options := domain.BackupOptions{RequestedScopes: domain.BackupScopes(), IncludeSensitiveData: true}
	preview, err := r.PreviewBackup(ctx, domain.BackupPreviewRequest{Options: options})
	must(err)
	password := domain.NewID("archive")
	archive, _, manifest, err := r.CreateBackupArchive(ctx, domain.BackupDownloadRequest{Options: options, PreviewDigest: preview.PreviewDigest, Passphrase: password})
	must(err)
	defer func() { _ = archive.Close() }()
	if !manifest.IncludesSensitiveData || manifest.RecordCounts["secretMaterials"] == 0 {
		t.Fatal("加密归档没有收录密钥材料")
	}
	if err := r.DeleteObject(ctx, "projects", projectID); err == nil || err.Error() != "PROJECT_HAS_APPLICATIONS" {
		t.Fatal("移除插件后未保护仍有应用的项目", err)
	}
	if err := r.DeleteSecretAsset(ctx, keyID); err == nil || err.Error() != "SECRET_ASSET_STILL_BOUND" {
		t.Fatal("移除插件后未保护主机绑定的密钥", err)
	}
	must(r.DeleteApplicationTemplate(ctx, templateID))
	must(r.DeleteApplicationAsset(ctx, appID))
	must(r.DeleteObject(ctx, "projects", projectID))
	must(r.DeleteObject(ctx, "domains", domainID))
	must(r.DeleteObject(ctx, "servers", serverID))
	must(r.DeleteSecretAsset(ctx, keyID))
	state := readState(t, ctx, r)
	for id, items := range map[string][]domain.Object{
		projectID: state.Projects, appID: state.ApplicationAssets, serverID: state.Servers,
		keyID: state.SecretAssets, domainID: state.Domains, templateID: state.ApplicationTemplates,
	} {
		if findObject(items, id) != nil {
			t.Fatalf("资产 %s 未被删除", id)
		}
	}
	available, err := store.HasSecretMaterial(ctx, keyRef)
	must(err)
	if available {
		t.Fatal("删除密钥后仍有残留材料")
	}
	assertNoPlugins()

	upload, err := r.StageRestoreUpload(ctx, archive, password)
	must(err)
	restore := domain.RestoreOptions{RequestedScopes: options.RequestedScopes, ConflictPolicy: domain.RestoreConflictAbortOnConflict}
	result, err := r.PreviewRestore(ctx, domain.RestorePreviewRequest{UploadID: upload.UploadID, Options: restore})
	must(err)
	if len(result.Blockers)+len(result.MissingSecretRefs) != 0 {
		t.Fatalf("归档无法完整恢复，阻断项 %v，缺失密钥数 %d", result.Blockers, len(result.MissingSecretRefs))
	}
	confirm(r.CreateRestoreTask(ctx, domain.RestoreExecuteRequest{UploadID: upload.UploadID, Options: restore, PreviewDigest: result.PreviewDigest}))
	assertAssets()
}
