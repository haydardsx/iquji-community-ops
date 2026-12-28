package application

import (
	"bytes"
	"encoding/json"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func testCertificateAccountInput() CertificateAccountInput {
	return CertificateAccountInput{Name: "生产签发", Config: domain.Object{"provider": "letsencrypt", "email": "ops@example.com", "termsAccepted": true, "eabEnabled": false}, HostBindings: []plugins.HostBinding{}}
}

func TestCertificateAccountConfirmedPersistenceAndIdempotency(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	request := WithTaskRequest(ctx, "account-create", "account-body")
	task, err := r.RequestCertificateAccount(request, "save_certificate_account", "", testCertificateAccountInput())
	if err != nil {
		t.Fatal(err)
	}
	repeated, err := r.RequestCertificateAccount(request, "save_certificate_account", "", testCertificateAccountInput())
	if err != nil || repeated.ID != task.ID {
		t.Fatal("幂等重试重复创建", err)
	}
	if len(readState(t, ctx, r).CertificateAccounts) != 0 {
		t.Fatal("确认前修改了账户资产")
	}
	if _, err = r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = r.RunWorkerOnce(ctx); err != nil {
		t.Fatal(err)
	}
	state := readState(t, ctx, r)
	if len(state.CertificateAccounts) != 1 || state.CertificateAccounts[0]["id"] != task.TargetID {
		t.Fatal("Worker 未持久化账户", state.CertificateAccounts)
	}
	value, err := r.CertificateAccounts(ctx)
	if err != nil || objectSlice(value["items"])[0]["inUse"] != false {
		t.Fatal("查询账户失败", err)
	}
}

func TestCertificateAccountSnapshotsEAB(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	kid := seedSecretAsset(t, ctx, r, domain.Object{"name": "EAB 标识", "assetType": "secret", "secretValue": "example-kid"})
	key := seedSecretAsset(t, ctx, r, domain.Object{"name": "EAB 密钥", "assetType": "secret", "secretValue": "ZXhhbXBsZQ"})
	input := testCertificateAccountInput()
	input.Config = domain.Object{"provider": "custom", "directoryUrl": "https://acme.example.com/directory", "email": "ops@example.com", "termsAccepted": true, "eabEnabled": true}
	input.HostBindings = []plugins.HostBinding{{Name: "eab-kid", SecretRef: stringValue(kid["secretRef"])}, {Name: "eab-hmac-key", SecretRef: stringValue(key["secretRef"])}}
	state := readState(t, ctx, r)
	if err := validateCertificateAccount(state, input); err != nil {
		t.Fatal(err)
	}
	state.CertificateAccounts = []domain.Object{{"id": "acme_example", "name": input.Name, "config": input.Config, "hostBindings": input.HostBindings}}
	operation := PluginOperationInput{Config: domain.Object{"certificateAccountId": "acme_example"}}
	task := domain.Task{Payload: domain.Object{}}
	if err := resolveCertificateAccount(state, &operation, &task); err != nil {
		t.Fatal(err)
	}
	if operation.Config["directoryUrl"] != input.Config["directoryUrl"] || len(operation.HostBindings) != 2 {
		t.Fatal("未绑定账户配置及秘密引用")
	}
	if authority, err := certificateAuthorityConfig(operation.Config); err != nil || authority.DirectoryURL != input.Config["directoryUrl"] {
		t.Fatal("引用账户的签发快照无法交付远端", err)
	}
	input.Config["email"] = "changed@example.com"
	if operation.Config["email"] != "ops@example.com" {
		t.Fatal("账户快照被后续变更影响")
	}
	for _, provider := range []string{"letsencrypt-staging", "buypass"} {
		input.Config["provider"] = provider
		if err := validateCertificateAccountDefinition(input); err == nil {
			t.Fatal("允许新建已隐藏的签发选项", provider)
		}
	}
}

func TestCertificateAccountInUseAndConcurrentDeletion(t *testing.T) {
	r, _, ctx := newFrpRuntime(t)
	input := testCertificateAccountInput()
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.CertificateAccounts = []domain.Object{{"id": "acme_example", "name": input.Name, "config": input.Config, "hostBindings": input.HostBindings}}
		state.PluginInstances = []domain.Object{{"id": "cert_instance", "config": domain.Object{"certificateAccountId": "acme_example"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.RequestCertificateAccount(ctx, "delete_certificate_account", "acme_example", CertificateAccountInput{}); err == nil || err.Error() != "CERTIFICATE_ACCOUNT_IN_USE" {
		t.Fatal("允许删除使用中账户", err)
	}
	rename := testCertificateAccountInput()
	rename.Name = "重新命名"
	if _, err := r.RequestCertificateAccount(ctx, "save_certificate_account", "acme_example", rename); err != nil {
		t.Fatal("拒绝安全重命名", err)
	}
	changed := testCertificateAccountInput()
	changed.Config["email"] = "changed@example.com"
	if _, err := r.RequestCertificateAccount(ctx, "save_certificate_account", "acme_example", changed); err == nil || err.Error() != "CERTIFICATE_ACCOUNT_IN_USE" {
		t.Fatal("允许静默改变使用中账户", err)
	}
	state := domain.State{Tasks: []domain.Task{{Status: "queued", Payload: domain.Object{"plan": domain.Object{"plugins": []domain.Object{{"config": domain.Object{"certificateAccountId": "acme_example"}}}}}}}}
	if !certificateAccountInUse(state, "acme_example") {
		t.Fatal("未识别模板排队操作引用")
	}
	locks := domain.CurrentTaskResources(state, domain.Task{Action: "install_application_template", TargetKind: "application_asset", TargetID: "app", Payload: state.Tasks[0].Payload})
	found := false
	for _, lock := range locks {
		if lock.Key == "certificate_account:acme_example" && !lock.Exclusive {
			found = true
		}
	}
	if !found {
		t.Fatal("模板安装未锁定引用的账户")
	}
}

func TestCertificateAccountBackupRoundTrip(t *testing.T) {
	input := testCertificateAccountInput()
	source := domain.State{CertificateAccounts: []domain.Object{{"id": "acme_example", "name": input.Name, "config": input.Config, "hostBindings": input.HostBindings}}, PluginInstances: []domain.Object{{"id": "cert_instance", "config": domain.Object{"certificateAccountId": "acme_example"}}}}
	scopes, _, err := domain.ResolveBackupScopeClosure(source, []domain.BackupScope{domain.BackupScopeServers})
	if err != nil {
		t.Fatal(err)
	}
	payload := domain.BuildBackupPayload(source, domain.BackupSchemaVersion, scopes, false)
	if payload.DomainsCertificates == nil || len(payload.DomainsCertificates.CertificateAccounts) != 1 {
		t.Fatal("服务器备份遗漏签发账户依赖")
	}
	restored := backupPayloadState(payload, scopes, false)
	if len(restored.CertificateAccounts) != 1 || objectMapFromAny(restored.PluginInstances[0]["config"])["certificateAccountId"] != "acme_example" {
		t.Fatal("恢复丢失账户或引用")
	}
}

func TestCertificateAccountEABWorkerPreservesSecretLocksAndBindings(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	kid := seedSecretAsset(t, ctx, r, domain.Object{"name": "EAB 标识", "assetType": "secret", "secretValue": "private-kid-fixture"})
	key := seedSecretAsset(t, ctx, r, domain.Object{"name": "EAB 密钥", "assetType": "secret", "secretValue": "cHJpdmF0ZS1rZXktZml4dHVyZQ"})
	input := testCertificateAccountInput()
	input.Config["eabEnabled"] = true
	input.HostBindings = []plugins.HostBinding{{Name: "eab-kid", SecretRef: stringValue(kid["secretRef"])}, {Name: "eab-hmac-key", SecretRef: stringValue(key["secretRef"])}}
	run := func(task domain.Task) {
		t.Helper()
		state := readState(t, ctx, r)
		stored := findTask(state.Tasks, task.ID)
		if stored == nil || !domain.TaskResourceScopeMatches(state, *stored) {
			t.Fatal("持久化后 EAB 秘密引用锁范围发生漂移")
		}
		for _, asset := range []domain.Object{kid, key} {
			found := false
			for _, lock := range stored.QueueResources {
				if lock.Key == "secret_asset:"+stringValue(asset["id"]) && !lock.Exclusive {
					found = true
				}
			}
			if !found {
				t.Fatal("排队操作遗漏 EAB 秘密引用锁")
			}
		}
		if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := r.RunWorkerOnce(ctx); err != nil {
			t.Fatal(err)
		}
		state = readState(t, ctx, r)
		if completed := findTask(state.Tasks, task.ID); completed == nil || completed.Status != "succeeded" {
			t.Fatal("EAB 操作未通过实际 Worker 执行", completed)
		}
	}
	account, err := r.RequestCertificateAccount(ctx, "save_certificate_account", "", input)
	if err != nil {
		t.Fatal(err)
	}
	run(account)
	// 签发实例独立安装，只有执行 HTTP-01 签发时才要求同机网关就绪。
	executor := &fakePluginExecutor{}
	r.BuiltinPluginExecutor = executor
	install, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "install_plugin", PackageID: "iquops-cert@1.0.0", Config: domain.Object{"certificateAccountId": account.TargetID}, Permissions: []string{"certificate-eab"}})
	if err != nil {
		t.Fatal(err)
	}
	run(install)
	if len(executor.inputs) != 1 || len(executor.inputs[0].HostPolicy.Secrets) != 2 || executor.inputs[0].Config["certificateAccountId"] != account.TargetID {
		t.Fatal("账户绑定未向受控执行器交付批准的秘密引用")
	}
	listed, err := r.CertificateAccounts(ctx)
	if err != nil {
		t.Fatal(err)
	}
	result, _ := r.GetOperationRun(ctx, account.ID)
	raw, _ := json.Marshal([]any{listed, result})
	for _, material := range []string{"private-kid-fixture", "cHJpdmF0ZS1rZXktZml4dHVyZQ"} {
		if bytes.Contains(raw, []byte(material)) {
			t.Fatal("账户查询或操作结果泄露 EAB 明文")
		}
	}
}

func TestCertificateInstallRequiresSavedAccount(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	for code, config := range map[string]domain.Object{
		"CERTIFICATE_ACCOUNT_REQUIRED":  testCertificateAccountInput().Config,
		"CERTIFICATE_ACCOUNT_NOT_FOUND": {"certificateAccountId": "missing"},
	} {
		_, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{
			Action: "install_plugin", PackageID: "iquops-cert@1.0.0", Config: config,
		})
		if err == nil || err.Error() != code {
			t.Fatalf("未绑定有效签发账户时预期 %s，实际为 %v", code, err)
		}
	}
}

func TestCertificateTemplateRequiresSavedAccountAndReusesInstance(t *testing.T) {
	runtime, ctx, input := templateInstallFixture(t)
	state := readState(t, ctx, runtime)
	account := testCertificateAccountInput()
	state.CertificateAccounts = []domain.Object{{"id": "acme_example", "config": account.Config, "hostBindings": account.HostBindings}}
	declaration := domain.Object{"pluginId": "iquops-cert", "version": "1.0.0", "role": "runtime", "config": account.Config}
	template := domain.Object{"plugins": []domain.Object{declaration}}
	if _, err := templatePluginSteps(state, template, input); err == nil || err.Error() != "CERTIFICATE_ACCOUNT_REQUIRED" {
		t.Fatal("模板允许绕过已创建的签发账户", err)
	}
	declaration["config"] = domain.Object{"certificateAccountId": "acme_example"}
	steps, err := templatePluginSteps(state, template, input)
	if err != nil || len(steps) != 1 || objectMapFromAny(steps[0]["config"])["email"] != account.Config["email"] {
		t.Fatal("模板未按账户引用生成签发配置", err)
	}
	state.PluginInstances = []domain.Object{{"id": "signer", "serverId": input.Roles["runtime"], "pluginId": "iquops-cert", "packageId": "iquops-cert@1.0.0", "status": "running", "config": steps[0]["config"], "permissions": []string{}}}
	declaration["config"] = domain.Object{}
	steps, err = templatePluginSteps(state, template, input)
	if err != nil || len(steps) != 1 || steps[0]["status"] != "reuse" || objectMapFromAny(steps[0]["config"])["certificateAccountId"] != "acme_example" {
		t.Fatal("复用签发实例时必须保留账户", err)
	}
}
