package application

import (
	"reflect"
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestImportedConfigurationReadinessKeepsUnknownSourceAndBindings(t *testing.T) {
	for _, source := range []struct {
		name    string
		present bool
		value   any
	}{{"旧空对象", true, domain.Object{}}, {"旧空值", true, nil}, {"缺失字段", false, nil}} {
		t.Run(source.name, func(t *testing.T) {
			r, store, ctx := newTaskTestRuntime(t)
			var originalSwarm domain.Object
			if err := store.MutateState(ctx, func(state *domain.State) error {
				state.Servers = []domain.Object{{"id": "new_server", "sshHostFingerprint": "verified"}}
				remote := discoveredFixture()
				item := objectSlice(remote["applications"])[0]
				item["missingBindings"] = []string{"sourceConfig", "environmentVariables"}
				cfg := objectMapFromAny(item["config"])
				cfg["sourceConfig"] = domain.Object{}
				cfg["environmentVariables"] = []domain.Object{}
				swarm := objectMapFromAny(cfg["swarmRuntime"])
				swarm["ports"] = []domain.Object{{"name": "http", "protocol": "http", "targetPort": 8080}}
				swarm["volumes"] = []domain.Object{{"name": "data", "target": "/data"}}
				mergeDiscovery(state, state.Servers[0], remote)
				local := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", "app_a")
				if source.present {
					local["sourceConfig"] = source.value
				}
				originalSwarm = cloneObject(objectMapFromAny(local["swarmRuntime"]))
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			swarm := cloneObject(originalSwarm)
			swarm["readiness"] = domain.Object{"path": "/ready", "statusCodes": []int{200}}
			saved, err := r.UpsertApplicationConfig(ctx, "app_a", domain.Object{"swarmRuntime": swarm})
			if err != nil {
				t.Fatal("未知来源阻止了独立就绪配置", err)
			}
			if _, present := saved["sourceConfig"]; present {
				t.Fatal("未知来源未规范为缺失")
			}
			actualSwarm := cloneObject(objectMapFromAny(saved["swarmRuntime"]))
			if objectMapFromAny(actualSwarm["readiness"])["path"] != "/ready" {
				t.Fatal("就绪配置未保存")
			}
			delete(actualSwarm, "readiness")
			if !reflect.DeepEqual(actualSwarm, originalSwarm) {
				t.Fatal("局部保存改变了既有服务、端口或卷")
			}
			state, err := store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			missing := objectStringSlice(findObject(state.Applications, "app_a")["discoveryMissingBindings"])
			if !slices.Equal(missing, []string{"sourceConfig", "environmentVariables"}) {
				t.Fatal("未显式补全的来源或变量被清除缺失标记", missing)
			}
			if _, err := r.ReleasePlanPreview(ctx, "app_a", domain.Object{}); err == nil || err.Error() != "DEPLOYMENT_BINDINGS_REQUIRED" {
				t.Fatal("缺失来源和绑定时允许发布", err)
			}
			if _, err := r.UpsertApplicationConfig(ctx, "app_a", domain.Object{"sourceConfig": domain.Object{"provider": "image", "image": "example/web:1"}}); err != nil {
				t.Fatal(err)
			}
			state, err = store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			missing = objectStringSlice(findObject(state.Applications, "app_a")["discoveryMissingBindings"])
			if !slices.Equal(missing, []string{"environmentVariables"}) {
				t.Fatal("补全来源同时清除了未确认变量", missing)
			}
		})
	}
}

func TestConfigurationRejectsExplicitInvalidSourceWithoutPartialSave(t *testing.T) {
	for _, source := range []any{nil, domain.Object{}, "invalid", domain.Object{"provider": "unknown"}, domain.Object{"provider": "image", "image": ""}} {
		r, store, ctx := newTaskTestRuntime(t)
		if err := store.MutateState(ctx, func(state *domain.State) error {
			state.Applications = []domain.Object{{"id": "app_a", "projectId": "project_a", "discoveryMissingBindings": []string{"sourceConfig"}}}
			state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app_a", "sourceConfig": domain.Object{}}}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		before, err := store.LoadState(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := r.UpsertApplicationConfig(ctx, "app_a", domain.Object{
			"sourceConfig": source,
			"swarmRuntime": domain.Object{"readiness": domain.Object{"path": "/ready", "statusCodes": []int{200}}},
		}); err == nil {
			t.Fatal("显式非法来源被接受")
		}
		after, err := store.LoadState(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(before.ApplicationDeploymentConfigs, after.ApplicationDeploymentConfigs) || !reflect.DeepEqual(before.Applications, after.Applications) {
			t.Fatal("来源失败保存部分覆盖了部署配置或缺失标记")
		}
	}
}

func TestConfigurationStillValidatesNonemptySavedSource(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Applications = []domain.Object{{"id": "app_a", "projectId": "project_a"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app_a", "sourceConfig": domain.Object{"provider": "git", "repositoryUrl": "invalid"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.UpsertApplicationConfig(ctx, "app_a", domain.Object{"swarmRuntime": domain.Object{}}); err == nil || err.Error() != "APPLICATION_GIT_URL_INVALID" {
		t.Fatal("非空来源绕过了正式校验", err)
	}
}

func TestDeploymentImportMarksEmptySourceAsMissing(t *testing.T) {
	for _, present := range []bool{false, true} {
		state := domain.EmptyState()
		state.Servers = []domain.Object{{"id": "new_server", "sshHostFingerprint": "verified"}}
		remote := discoveredFixture()
		item := objectSlice(remote["applications"])[0]
		cfg := objectMapFromAny(item["config"])
		delete(cfg, "sourceConfig")
		if present {
			cfg["sourceConfig"] = domain.Object{}
		}
		item["missingBindings"] = []string{"environmentVariables"}
		mergeDiscovery(&state, state.Servers[0], remote)
		local := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", "app_a")
		if _, supplied := local["sourceConfig"]; supplied {
			t.Fatal("导入保留了虚假的空来源")
		}
		missing := objectStringSlice(findObject(state.Applications, "app_a")["discoveryMissingBindings"])
		if !slices.Equal(missing, []string{"environmentVariables", "sourceConfig"}) || !slices.Equal(objectStringSlice(item["missingBindings"]), missing) {
			t.Fatal("导入缺失来源未保留在应用和盘点结果中", missing)
		}
	}
}
