package application

import (
	"context"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func templateResumeFixture(t *testing.T, status, provider string) (*Runtime, context.Context, domain.Task) {
	t.Helper()
	r, store, ctx := newTaskTestRuntime(t)
	plan := domain.Object{"runtimeKind": "swarm", "applicationId": "asset", "deploymentId": "deployment", "projectId": domain.BuiltinProjectID, "releasePlanId": "release", "name": "生产", "config": domain.Object{}, "template": domain.Object{"id": "template"}, "plugins": []domain.Object{}}
	previous := domain.Task{ID: "previous", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset", Status: "failed", Payload: domain.Object{"plan": cloneObject(plan)}}
	plan["resumeOperationId"] = previous.ID
	task := domain.Task{ID: "resumed", Action: templateInstallAction, TargetKind: "application_asset", TargetID: "asset", Status: "executing", Payload: domain.Object{"plan": plan}}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Tasks = []domain.Task{previous, task}
		state.ApplicationAssets = []domain.Object{{"id": "asset", "projectId": domain.BuiltinProjectID, "name": "应用"}}
		config := domain.Object{"id": "config", "applicationId": "deployment"}
		state.ApplicationDeploymentConfigs = []domain.Object{config}
		state.Applications = []domain.Object{{"id": "deployment", "projectId": domain.BuiltinProjectID, "parentApplicationId": "asset", "name": "应用", "deploymentName": "生产", "templateInstallOperationId": previous.ID, "templateInstallConfigRevision": routeRevision(config)}}
		state.ReleasePlans = []domain.Object{{"id": "release", "projectId": domain.BuiltinProjectID, "applicationId": "deployment", "operationRunId": previous.ID, "status": status, "buildSnapshot": domain.Object{"sourceSnapshot": domain.Object{"provider": provider}}}}
		if provider == "git" {
			state.ReleasePlans[0]["jenkinsRunId"] = "remote-run"
			state.JenkinsReleaseRuns = []domain.Object{{"id": "remote-run", "applicationId": "deployment", "releasePlanId": "release", "operationRunId": previous.ID, "taskId": previous.ID, "status": status, "tokenHash": "original-token-hash", "callbackTokenHash": "original-callback-hash", "jobPath": "job/original"}}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Applications[0]["templateInstallConfigRevision"] = routeRevision(state.ApplicationDeploymentConfigs[0])
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return r, ctx, task
}

func TestTemplateResumeAtomicallyTransfersJenkinsOwnerWithoutNewRemoteRun(t *testing.T) {
	r, ctx, task := templateResumeFixture(t, "triggered", "git")
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		plan := objectMapFromAny(findTask(state.Tasks, task.ID).Payload["plan"])
		if err := validateTemplateResume(*state, task, plan); err != nil {
			return err
		}
		return claimTemplateRelease(state, task, plan, state.Applications[0], state.ReleasePlans[0])
	})
	if err != nil {
		t.Fatal(err)
	}
	state, _ := r.Store.LoadState(ctx)
	run := state.JenkinsReleaseRuns[0]
	if len(state.JenkinsReleaseRuns) != 1 || run["id"] != "remote-run" || run["tokenHash"] != "original-token-hash" || run["callbackTokenHash"] != "original-callback-hash" || run["jobPath"] != "job/original" {
		t.Fatal("恢复改变了远端运行身份或授权材料", run)
	}
	if run["operationRunId"] != task.ID || run["taskId"] != task.ID || run["previousOperationRunId"] != "previous" || state.ReleasePlans[0]["operationRunId"] != task.ID || state.Applications[0]["templateInstallOperationId"] != task.ID {
		t.Fatal("运行及发布快照没有原子转移归属", run, state.ReleasePlans)
	}
	child := task
	child.TargetKind, child.TargetID = "application", "deployment"
	child.Payload = domain.Object{"releasePlanId": "release"}
	if id, err := r.resolveJenkinsReleasePlanForTask(ctx, child); err != nil || id != "release" {
		t.Fatal("新父操作不能接续原发布计划", id, err)
	}
}

func TestTemplateResumeRejectsTerminalFailureAndForeignOwnership(t *testing.T) {
	for _, mutation := range []string{"terminal", "foreign-run", "foreign-deployment", "active-parent"} {
		t.Run(mutation, func(t *testing.T) {
			r, ctx, task := templateResumeFixture(t, "triggered", "git")
			if err := r.Store.MutateState(ctx, func(state *domain.State) error {
				switch mutation {
				case "terminal":
					state.JenkinsReleaseRuns[0]["status"] = "failed"
				case "foreign-run":
					state.JenkinsReleaseRuns[0]["operationRunId"] = "other"
				case "foreign-deployment":
					state.Applications[0]["templateInstallOperationId"] = "other"
				case "active-parent":
					state.Tasks[0].Status = "executing"
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if _, err := r.executeTemplateInstall(ctx, task); err == nil || mutation == "terminal" && err.Error() != "APPLICATION_TEMPLATE_RELEASE_RECOVERY_REQUIRED" {
				t.Fatal("恢复未拒绝不安全状态", err)
			}
			state, _ := r.Store.LoadState(ctx)
			if state.ReleasePlans[0]["operationRunId"] != "previous" {
				t.Fatal("失败恢复提交了部分归属变更")
			}
		})
	}
}

func TestTemplateResumeSucceededReleaseDoesNotDeployAgain(t *testing.T) {
	for _, provider := range []string{"image", "git"} {
		t.Run(provider, func(t *testing.T) {
			r, ctx, task := templateResumeFixture(t, "succeeded", provider)
			// 不配置任何远端执行器，原成功事实应直接结束父操作。
			if _, err := r.executeTemplateInstall(ctx, task); err != nil {
				t.Fatal("已成功发布被重新执行", err)
			}
			state, _ := r.Store.LoadState(ctx)
			if len(state.ReleasePlans) != 1 || state.ReleasePlans[0]["id"] != "release" || state.ReleasePlans[0]["operationRunId"] != task.ID {
				t.Fatal("恢复重复创建发布计划", state.ReleasePlans)
			}
			if _, err := r.executeTemplateInstall(ctx, task); err != nil {
				t.Fatal("同一父操作重启不幂等", err)
			}
		})
	}
}

func TestTemplatePluginReuseRejectsIdentityAndPermissionDrift(t *testing.T) {
	for _, field := range []string{"serverId", "pluginId", "packageId", "version", "config", "permissions", "hostBindings", "digest"} {
		t.Run(field, func(t *testing.T) {
			pkg := pluginTestPackage("1.0.0", []string{"echo"})
			step := domain.Object{"instanceId": "instance", "serverId": "server", "pluginId": "example-echo", "packageSnapshot": cloneObject(pkg), "config": domain.Object{}, "permissions": []string{"echo"}, "hostBindings": []domain.Object{}, "status": "reuse"}
			instance := domain.Object{"id": "instance", "serverId": "server", "pluginId": "example-echo", "packageId": pkg["id"], "version": "1.0.0", "config": domain.Object{}, "permissions": []string{"echo"}, "hostBindings": []domain.Object{}, "status": "running"}
			state := domain.State{PluginPackages: []domain.Object{pkg}, PluginInstances: []domain.Object{instance}}
			if ready, err := validateTemplatePluginStep(state, step); err != nil || !ready {
				t.Fatal("合法复用被拒绝", err)
			}
			switch field {
			case "config":
				instance[field] = domain.Object{"changed": true}
			case "permissions":
				instance[field] = []string{}
			case "hostBindings":
				instance[field] = []domain.Object{{"name": "secret", "secretRef": "other"}}
			case "digest":
				pkg[field] = "changed"
			default:
				instance[field] = "other"
			}
			if _, err := validateTemplatePluginStep(state, step); err == nil {
				t.Fatal("冻结插件声明漂移后仍可复用", field)
			}
		})
	}
}
