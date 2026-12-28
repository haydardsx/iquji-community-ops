package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func templateInstallFixture(t *testing.T) (*Runtime, context.Context, TemplateInstallInput) {
	t.Helper()
	r, store, ctx := newFrpRuntime(t)
	err := store.MutateState(ctx, func(state *domain.State) error {
		state.ApplicationAssets = []domain.Object{{"id": "asset_one", "name": "示例应用", "projectId": domain.BuiltinProjectID}}
		state.Servers = []domain.Object{readinessServer("server_one", domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmControlAvailable": true, "swarmClusterId": "cluster_one", "swarmNodeId": "node_one", "swarmVerificationStatus": "verified"})}
		state.ApplicationTemplates = []domain.Object{{"id": "image-example", "name": "镜像示例", "description": "", "config": domain.Object{"runtimeKind": "swarm", "sourceConfig": domain.Object{"provider": "image", "image": "nginx:stable"}, "services": []domain.Object{{"slotKey": "main"}}, "swarmRuntime": domain.Object{"overlayNetwork": "example"}}, "plugins": []domain.Object{{"pluginId": "iquops-deploy", "version": "1.0.0", "role": "runtime"}}}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return r, ctx, TemplateInstallInput{ApplicationID: "asset_one", Name: "生产", Roles: map[string]string{"runtime": "server_one"}}
}

func TestTemplateInstallFreezesRevisionAndQueuesOnce(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	preview, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	again, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil || preview["revision"] != again["revision"] {
		t.Fatal("只读预览不稳定", err)
	}
	input.Revision = stringValue(preview["revision"])
	request := WithTaskRequest(ctx, "template-request", "same-input")
	task, err := r.RequestTemplateInstall(request, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	retry, err := r.RequestTemplateInstall(request, "image-example", input)
	if err != nil || retry.ID != task.ID {
		t.Fatal("重试重复排队", err)
	}
	state, _ := r.Store.LoadState(ctx)
	if len(state.Applications) != 0 || len(state.PluginInstances) != 0 {
		t.Fatal("确认前创建了实例或部署")
	}
	if !domain.TaskResourceScopeMatches(state, task) {
		t.Fatal("模板资源锁不稳定")
	}
	plan := objectMapFromAny(task.Payload["plan"])
	for _, key := range []string{"application_asset:asset_one", "application:" + stringValue(plan["deploymentId"]), "server:server_one", "plugin-catalog"} {
		found := false
		for _, lock := range task.QueueResources {
			if lock.Key == key {
				found = true
			}
		}
		if !found {
			t.Fatal("缺少资源锁", key, task.QueueResources)
		}
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error { s.ApplicationTemplates[0]["description"] = "已变化"; return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err = r.RequestTemplateInstall(ctx, "image-example", input); err == nil || err.Error() != "APPLICATION_TEMPLATE_PREVIEW_CHANGED" {
		t.Fatal("允许过时预览提交", err)
	}
}

func TestTemplateInstallResumePreservesAllocatedIdentity(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	preview, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	input.Revision = stringValue(preview["revision"])
	task, err := r.RequestTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	plan := objectMapFromAny(task.Payload["plan"])
	step := objectSlice(plan["plugins"])[0]
	if err = r.Store.MutateState(ctx, func(s *domain.State) error {
		findTask(s.Tasks, task.ID).Status = "failed"
		s.PluginInstances = append(s.PluginInstances, domain.Object{"id": step["instanceId"], "serverId": step["serverId"], "pluginId": step["pluginId"], "packageId": objectMapFromAny(step["packageSnapshot"])["id"], "status": "running", "config": step["config"], "permissions": step["permissions"], "hostBindings": step["hostBindings"]})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	input.ResumeOperationID = task.ID
	resumed, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	next := objectMapFromAny(resumed["plan"])
	if next["deploymentId"] != plan["deploymentId"] || objectSlice(next["plugins"])[0]["status"] != "reuse" {
		t.Fatal("恢复未复用已完成步骤", next)
	}
	input.Name = "另外一个部署"
	if _, err = r.PreviewTemplateInstall(ctx, "image-example", input); err == nil {
		t.Fatal("恢复允许改变原部署")
	}
}

func TestTemplatePluginsRejectBindingsAndPrivilegeExpansion(t *testing.T) {
	if err := validateTemplatePlugins([]domain.Object{{"pluginId": "example", "version": "1.0.0", "role": "runtime", "config": domain.Object{"nested": domain.Object{"secretRef": "private"}}}}); err == nil {
		t.Fatal("导出模板携带本地秘密引用")
	}
	r, ctx, input := templateInstallFixture(t)
	input.PluginBindings = []domain.Object{{"pluginId": "iquops-deploy", "serverId": "server_one", "config": domain.Object{}, "permissions": []string{"unregistered.permission"}}}
	if _, err := r.PreviewTemplateInstall(ctx, "image-example", input); err == nil {
		t.Fatal("接受未声明权限")
	}
	input.PluginBindings = nil
	input.SlotServers = map[string]string{"main": "server_other"}
	if _, err := r.PreviewTemplateInstall(ctx, "image-example", input); err == nil {
		t.Fatal("接受未授权部署节点")
	}
}

func TestTemplatePluginsCannotDowngradeDeclaredBuildRole(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	template := cloneObject(state.ApplicationTemplates[0])
	template["config"] = domain.Object{"runtimeKind": "swarm", "sourceConfig": domain.Object{"provider": "git"}}
	template["plugins"] = []domain.Object{{"pluginId": "iquops-deploy", "version": "1.0.0", "role": "build", "config": domain.Object{"role": "build"}}}
	input.Roles["build"] = "server_one"
	input.PluginBindings = []domain.Object{{"pluginId": "iquops-deploy", "serverId": "server_one", "config": domain.Object{"role": "runtime"}}}
	if _, err := templatePluginSteps(state, template, input); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED" {
		t.Fatal("构建角色被绑定覆盖", err)
	}
	input.PluginBindings[0]["config"] = domain.Object{"role": "build"}
	steps, err := templatePluginSteps(state, template, input)
	if err != nil || len(steps) != 1 || objectMapFromAny(steps[0]["config"])["role"] != "build" {
		t.Fatal("同节点构建与运行未合并", steps, err)
	}
}

func TestTemplateInstallRejectsNameClaimedWhileQueued(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{{"id": "deploy-plugin", "serverId": "server_one", "pluginId": "iquops-deploy", "packageId": "iquops-deploy@1.0.0", "version": "1.0.0", "status": "running", "config": domain.Object{}, "permissions": []string{}, "hostBindings": []domain.Object{}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	preview, err := r.PreviewTemplateInstall(ctx, "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	input.Revision = stringValue(preview["revision"])
	first, err := r.RequestTemplateInstall(WithTaskRequest(ctx, "first-request", "same-input"), "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	second, err := r.RequestTemplateInstall(WithTaskRequest(ctx, "second-request", "same-input"), "image-example", input)
	if err != nil {
		t.Fatal(err)
	}
	firstID := objectMapFromAny(first.Payload["plan"])["deploymentId"]
	secondID := objectMapFromAny(second.Payload["plan"])["deploymentId"]
	if firstID == secondID {
		t.Fatal("两个独立请求没有分配独立部署身份")
	}
	// 模拟前序任务已创建部署，后序任务仍持有入队时有效的预览。
	if err := r.Store.MutateState(ctx, func(state *domain.State) error {
		findTask(state.Tasks, first.ID).Status = "succeeded"
		state.Applications = append(state.Applications, domain.Object{"id": firstID, "parentApplicationId": input.ApplicationID, "projectId": domain.BuiltinProjectID, "name": "示例应用", "deploymentName": input.Name})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.executeTemplateInstall(ctx, second); err == nil || err.Error() != "DEPLOYMENT_NAME_CONFLICT" {
		t.Fatal("排队期间占用的部署名称未拒绝", err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(state.Applications) != 1 || state.Applications[0]["id"] != firstID || len(state.ReleasePlans) != 0 || findObject(state.Applications, stringValue(secondID)) != nil {
		t.Fatal("名称冲突后仍创建了部署或发布计划")
	}
}

func TestMissingTemplateProviderNeverSchedules(t *testing.T) {
	r, ctx, input := templateInstallFixture(t)
	if err := r.Store.MutateState(ctx, func(s *domain.State) error { delete(s.ApplicationTemplates[0], "plugins"); return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := r.PreviewTemplateInstall(ctx, "image-example", input); err == nil || err.Error() != "APPLICATION_TEMPLATE_PROVIDER_REQUIRED" {
		t.Fatal(err)
	}
	state, _ := r.Store.LoadState(ctx)
	if len(state.Tasks)+len(state.PluginInstances)+len(state.Applications) != 0 {
		t.Fatal("补装或创建业务对象")
	}
}
