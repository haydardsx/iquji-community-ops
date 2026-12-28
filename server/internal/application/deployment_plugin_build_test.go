package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentBuildPluginInstallsMissingJenkinsAndAdoptsVerifiedRuntime(t *testing.T) {
	for _, scenario := range []string{"missing", "current", "old", "unavailable", "query"} {
		t.Run(scenario, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			expected := withManagedRuntimeDefaults(ServerRuntimeExecutionInput{JenkinsBundleVersion: r.Config.JenkinsBundleVersion}).JenkinsBundleVersion
			metrics := domain.Object{"docker": true, "jenkins": true, "jenkinsStatus": "running", "jenkinsBundleVersion": expected}
			if scenario == "missing" || scenario == "query" {
				metrics["jenkins"], metrics["jenkinsStatus"] = false, "missing"
			}
			if scenario == "old" {
				metrics["jenkinsBundleVersion"] = "v1-legacy"
			}
			if scenario == "unavailable" {
				metrics["jenkins"], metrics["jenkinsStatus"] = false, "unavailable"
			}
			executor := &fakeServerRuntimeExecutor{probeResult: domain.Object{"metrics": metrics}}
			installs := 0
			executor.installJenkins = func(_ context.Context, input ServerRuntimeExecutionInput) (domain.Object, error) {
				installs++
				if input.Server["id"] != "srv_gateway" || input.SSHKey == "" {
					t.Fatal("没有复用受控服务器执行输入")
				}
				executor.probeResult = domain.Object{"metrics": domain.Object{"docker": true, "jenkins": true, "jenkinsStatus": "running", "jenkinsBundleVersion": expected}}
				return domain.Object{}, nil
			}
			r.ServerRuntimeExecutor = executor
			state, _ := store.LoadState(ctx)
			manifest, err := pluginManifest(pluginPackage(state, "iquops-deploy@1.0.0"))
			if err != nil {
				t.Fatal(err)
			}
			task := domain.Task{Action: "install_plugin", TargetKind: "server", TargetID: "srv_gateway"}
			input := PluginExecutionInput{Server: findObject(state.Servers, "srv_gateway"), Manifest: manifest, Config: domain.Object{"role": "build"}, Instance: domain.Object{"status": "installing"}}
			if scenario == "query" {
				task.Action, input.PluginAction = "invoke_plugin_action", "status"
			}
			result, err := r.executeDeploymentPlugin(ctx, task, input)
			if scenario == "missing" || scenario == "current" {
				if err != nil || result["status"] != "running" || objectMapFromAny(result["health"])["jenkinsBundleVersion"] != expected {
					t.Fatal("构建角色没有核验预期运行包", result, err)
				}
			} else if err == nil {
				t.Fatal("没有拒绝旧版或不可用的构建器")
			}
			if (installs == 1) != (scenario == "missing") {
				t.Fatal("接管或只读状态查询错误触发了安装", installs)
			}
		})
	}
}

func TestTemplateInstallationProtectsApplicationAssetAndDeployment(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.ApplicationAssets = []domain.Object{{"id": "asset", "name": "应用", "projectId": domain.BuiltinProjectID}}
		state.Applications = []domain.Object{{"id": "deployment", "parentApplicationId": "asset", "projectId": domain.BuiltinProjectID, "name": "应用", "deploymentName": "生产"}}
		state.Tasks = []domain.Task{{ID: "install", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset", Status: "executing", Payload: domain.Object{"plan": domain.Object{"runtimeKind": "swarm", "applicationId": "asset", "deploymentId": "deployment"}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	checks := []func() error{
		func() error { return r.DeleteApplicationAsset(ctx, "asset") },
		func() error {
			_, err := r.SaveApplicationAsset(ctx, "asset", domain.Object{"name": "改名"})
			return err
		},
		func() error { return r.DeleteObject(ctx, "applications", "deployment") },
		func() error {
			_, err := r.RenameDeployment(ctx, "deployment", domain.Object{"name": "改名"})
			return err
		},
		func() error { _, err := r.UpsertApplicationConfig(ctx, "deployment", domain.Object{}); return err },
	}
	for _, check := range checks {
		if err := check(); err == nil || err.Error() != "APPLICATION_OPERATION_ACTIVE" && err.Error() != "TASK_ALREADY_ACTIVE" {
			t.Fatal("模板安装期间允许修改或删除其资产/部署", err)
		}
	}
}

func TestDeploymentBuildCannotReuseRuntimeRole(t *testing.T) {
	state := domain.State{PluginInstances: []domain.Object{{"pluginId": "iquops-deploy", "serverId": "build", "status": "running", "config": domain.Object{}}}}
	config := domain.Object{"runtimeKind": "swarm", "buildServerId": "build"}
	if err := deploymentPluginGuard(state, config); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED" {
		t.Fatal("运行角色被误用为构建角色", err)
	}
	state.PluginInstances[0]["config"] = domain.Object{"role": "build"}
	if err := deploymentPluginGuard(state, config); err != nil {
		t.Fatal(err)
	}
}
