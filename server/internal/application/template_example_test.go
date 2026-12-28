package application

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 使用公开示例原件通过包与模板导入入口，只有远端的容器执行和采样使用替身。
func publisherExample(t *testing.T, filename string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "examples", "plugins", "deployment", filename))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func runTemplateExampleTask(t *testing.T, ctx context.Context, r *Runtime, task domain.Task, status string) {
	t.Helper()
	if task.Status != "pending_confirmation" {
		t.Fatalf("写操作未等待确认 %s", task.Status)
	}
	if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	if result, err := r.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
		t.Fatal("操作未被执行", err)
	}
	result, err := r.GetOperationRun(ctx, task.ID)
	if err != nil || result["status"] != status || result["targetId"] != task.TargetID || result["action"] != task.Action {
		t.Fatalf("操作记录不符 %v %v", result, err)
	}
}

func publisherFixture(t *testing.T) (*Runtime, context.Context, TemplateInstallInput) {
	t.Helper()
	r, ctx, _ := templateInstallFixture(t)
	var input TemplateInstallInput
	if err := json.Unmarshal(publisherExample(t, "bindings.json"), &input); err != nil {
		t.Fatal(err)
	}
	var doc domain.Object
	if err := json.Unmarshal(publisherExample(t, "template.json"), &doc); err != nil {
		t.Fatal(err)
	}
	importInput := TemplateImport{Document: doc, Policy: "skip"}
	preview, err := r.ImportApplicationTemplates(ctx, importInput, true)
	if err != nil {
		t.Fatal(err)
	}
	importInput.Revision = stringValue(preview["revision"])
	if _, err := r.ImportApplicationTemplates(ctx, importInput, false); err != nil {
		t.Fatal(err)
	}
	if _, err := r.PreviewTemplateInstall(ctx, "example-release", input); err == nil || err.Error() != "PLUGIN_PACKAGE_NOT_FOUND" {
		t.Fatal("缺包时未拒绝或回退到随包插件", err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil || len(state.Tasks)+len(state.Applications)+len(state.PluginInstances) != 0 {
		t.Fatal("缺包预览产生业务写入", err)
	}
	var data bytes.Buffer
	archive := zip.NewWriter(&data)
	for _, name := range []string{"manifest.json", "ui/index.html"} {
		f, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write(publisherExample(t, name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	task, err := r.ImportPluginPackage(ctx, &data)
	if err != nil {
		t.Fatal(err)
	}
	runTemplateExampleTask(t, ctx, r, task, "succeeded")
	if err := r.Store.UpsertSecretMaterial(ctx, "secret-ssh", "测试材料"); err != nil {
		t.Fatal(err)
	}
	if err := r.Store.MutateState(ctx, func(s *domain.State) error {
		s.Servers[0]["secretAssetIds"] = []string{"key"}
		s.SecretAssets = []domain.Object{{"id": "key", "assetType": "ssh_key", "purpose": "deployment_server", "secretRef": "secret-ssh"}}
		r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{probeResult: domain.Object{"metrics": cloneObject(serverRuntimeMetrics(s.Servers[0]))}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return r, ctx, input
}

func queuePublisher(t *testing.T, r *Runtime, ctx context.Context, input TemplateInstallInput) domain.Task {
	t.Helper()
	preview, err := r.PreviewTemplateInstall(ctx, "example-release", input)
	if err != nil {
		t.Fatal(err)
	}
	plan := objectMapFromAny(preview["plan"])
	steps := objectSlice(plan["plugins"])
	if len(steps) != 1 || steps[0]["pluginId"] != "example-publisher" || steps[0]["action"] != "publish" || len(objectMapFromAny(plan["config"])) != 0 {
		t.Fatal("发布器未显式选中或混入其他部署配置")
	}
	input.Revision = stringValue(preview["revision"])
	task, err := r.RequestTemplateInstall(ctx, "example-release", input)
	if err != nil {
		t.Fatal(err)
	}
	return task
}

func TestTemplatePublicProviderInstallWorkspaceAndHome(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	task := queuePublisher(t, r, ctx, input)
	if len(executor.inputs) != 0 {
		t.Fatal("未确认即执行了插件")
	}
	runTemplateExampleTask(t, ctx, r, task, "succeeded")
	if len(executor.inputs) != 2 || executor.inputs[0].Action != "install_plugin" || executor.inputs[1].PluginAction != "publish" {
		t.Fatal("首次安装没有按计划调用发布器")
	}
	action := executor.inputs[1]
	if action.OperationID != task.ID || action.Arguments["applicationId"] != input.ApplicationID ||
		action.Arguments["deploymentId"] != objectMapFromAny(task.Payload["plan"])["deploymentId"] ||
		action.HostPolicy.Assets["origin"]["id"] != input.ApplicationID || len(action.Arguments) != 3 {
		t.Fatal("发布动作越过所选资产或丢失幂等身份")
	}
	instanceID := stringValue(action.Instance["id"])
	workspace, err := r.PluginFrontend(ctx, instanceID)
	if err != nil || objectMapFromAny(objectMapFromAny(workspace["manifest"])["workspace"])["title"] != "示例发布器" ||
		workspace["html"] != string(publisherExample(t, "ui/index.html")) {
		t.Fatal("未找到声明的工作区", err)
	}
	card := &fakeReadOnlyPluginSummaryExecutor{result: domain.Object{
		"status": "ready", "target": domain.Object{"kind": "instance", "instanceId": instanceID},
		"resources": []domain.Object{{"serverId": input.Roles["runtime"], "serverName": "示例发布器", "agentStatus": "online", "sampleStatus": "fresh", "memoryPercent": 20, "networkReceivedBytes": 42}},
	}}
	r.PluginExecutor = card
	home, err := r.PluginHomeCards(ctx)
	items := objectSlice(home["items"])
	if err != nil || len(items) != 1 || items[0]["defaultSize"] != "large" || len(objectSlice(items[0]["resources"])) != 1 || objectSlice(items[0]["resources"])[0]["instanceId"] != instanceID ||
		len(card.inputs) != 1 || card.inputs[0].PluginAction != "resources" || objectMapFromAny(objectMapFromAny(items[0]["target"])["search"])["instanceId"] != instanceID {
		t.Fatal("只读组合图表未正确注册或跳转", home, err)
	}
	objectSlice(card.result["resources"])[0]["serverId"] = "other"
	home, err = r.PluginHomeCards(ctx)
	items = objectSlice(home["items"])
	if err != nil || len(items) != 1 || items[0]["status"] != "unavailable" || len(objectSlice(items[0]["resources"])) != 0 {
		t.Fatal("返回了其他实例的数据", err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil || len(state.Tasks) != 2 || len(state.Applications)+len(state.ReleasePlans) != 0 || len(blockingReferences(state, "application", input.ApplicationID)) == 0 {
		t.Fatal("错误创建发布数据、摘要任务或丢失占用", err)
	}
}

func TestTemplatePublicProviderResumeFailedInstall(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	executor := &fakePluginExecutor{err: errors.New("PLUGIN_HEALTH_FAILED")}
	r.PluginExecutor = executor
	first := queuePublisher(t, r, ctx, input)
	runTemplateExampleTask(t, ctx, r, first, "failed")
	input.ResumeOperationID = first.ID
	next := queuePublisher(t, r, ctx, input)
	executor.err = nil
	runTemplateExampleTask(t, ctx, r, next, "succeeded")
	if len(executor.inputs) != 3 || executor.inputs[0].Instance["id"] != executor.inputs[1].Instance["id"] ||
		executor.inputs[2].Arguments["deploymentId"] != objectMapFromAny(first.Payload["plan"])["deploymentId"] {
		t.Fatal("恢复更换了实例或部署标识")
	}
}

func TestTemplatePublicProviderRechecksBindingAndServer(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	invalid := input
	invalid.PluginBindings = nil
	if _, err := r.PreviewTemplateInstall(ctx, "example-release", invalid); err == nil || err.Error() != "PLUGIN_HOST_BINDING_DENIED" {
		t.Fatal("无应用授权仍可预览", err)
	}
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	task := queuePublisher(t, r, ctx, input)
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.Servers[0]["sshHostFingerprint"] = "changed"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	runTemplateExampleTask(t, ctx, r, task, "failed")
	state, err := r.Store.LoadState(ctx)
	if err != nil || len(executor.inputs)+len(state.PluginInstances) != 0 {
		t.Fatal("目标变化后仍创建实例", err)
	}
}

func TestTemplatePublicProviderEnvironmentAndDisabledPackage(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	pkg := state.PluginPackages[0]
	manifest := objectMapFromAny(pkg["manifest"])
	objectSlice(manifest["environmentRequirements"])[0]["minimumVersion"] = "27.1.0"
	serverRuntimeMetrics(state.Servers[0])["dockerVersion"] = "27.0.0"
	if _, err := templateInstallPlan(state, "example-release", input); err == nil || err.Error() != "PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT" {
		t.Fatal("不兼容的运行环境可通过预览", err)
	}
	state.PluginChoices = map[string]string{stringValue(pkg["id"]): "disabled"}
	if _, err := templateInstallPlan(state, "example-release", input); err == nil || err.Error() != "PLUGIN_PACKAGE_NOT_FOUND" {
		t.Fatal("停用后仍接收新任务", err)
	}
	manifest["environmentRequirements"] = []domain.Object{}
	state.PluginInstances = []domain.Object{{"id": "retained", "serverId": "server_one", "status": "stopped", "packageId": pkg["id"], "pluginId": manifest["id"]}}
	if impact, err := swarmUninstallReferenceImpact(state, "server_one", ""); err != nil || len(impact.Reasons) != 0 {
		t.Fatal("无效清单不应推断 Swarm 占用", impact, err)
	}
	if users := sharedEnvironmentUsers(state, []string{"server_one"}, "docker"); len(users) != 0 {
		t.Fatal("无效清单不应推断 Docker 占用", users)
	}
}

func TestTemplatePublicProviderResumeCannotReplaceInstance(t *testing.T) {
	r, ctx, input := publisherFixture(t)
	r.PluginExecutor = &fakePluginExecutor{err: errors.New("PLUGIN_HEALTH_FAILED")}
	first := queuePublisher(t, r, ctx, input)
	runTemplateExampleTask(t, ctx, r, first, "failed")
	if err := r.Store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances[0]["id"], s.PluginInstances[0]["status"] = "replacement", "running"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	input.ResumeOperationID = first.ID
	if _, err := r.PreviewTemplateInstall(ctx, "example-release", input); err == nil || err.Error() != "APPLICATION_TEMPLATE_PREVIEW_CHANGED" {
		t.Fatal("恢复时接受了其他实例", err)
	}
}
