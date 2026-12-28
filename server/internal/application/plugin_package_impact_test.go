package application

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestPackageRemovalImpactMatchesChecksWithoutReturningBusinessData(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	const id = "iquops-tinyslb@1.0.0"
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Servers = []domain.Object{
			{"id": "private-host-one", "health": domain.Object{"metrics": domain.Object{"swarmClusterId": "private-cluster"}}},
			{"id": "private-host-two", "health": domain.Object{"metrics": domain.Object{"swarmClusterId": "private-cluster"}}},
		}
		s.PluginInstances = []domain.Object{
			{"id": "private-gateway", "serverId": "private-host-one", "pluginId": "iquops-tinyslb", "packageId": id, "status": "running"},
			{"id": "private-stopped", "serverId": "private-host-two", "pluginId": "iquops-tinyslb", "packageId": id, "status": "stopped"},
			{"id": "private-cert", "serverId": "private-host-one", "pluginId": "iquops-cert", "packageId": "iquops-cert@1.0.0", "status": "stopped"},
		}
		s.AssetReferences = []domain.Object{{"pluginId": "iquops-tinyslb", "instanceId": "private-missing", "assetId": "private-key", "assetKind": "secret_asset", "purpose": "private-purpose"}}
		step := domain.Object{"packageSnapshot": pluginPackage(*s, id)}
		s.Tasks = []domain.Task{
			{ID: "private-job", Action: templateInstallAction, Status: "pending_confirmation", Payload: domain.Object{"plan": domain.Object{"plugins": []domain.Object{step, step}}}},
			{ID: "private-old", Action: "apply_gateway_route", Status: "succeeded"},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	check := func(instances, running, dependents, tasks, refs, environments int, disable, remove bool) {
		t.Helper()
		result, err := r.PluginPackages(ctx)
		if err != nil {
			t.Fatal(err)
		}
		impact := objectMapFromAny(findObject(objectSlice(result["items"]), id)["removalImpact"])
		want := domain.Object{"instances": instances, "runningInstances": running, "dependents": dependents, "activeTasks": tasks, "references": refs, "environments": environments, "canDisable": disable, "canRemove": remove}
		if routeRevision(impact) != routeRevision(want) {
			t.Fatalf("影响预览与占用不符，得到 %v，预期 %v", impact, want)
		}
		raw, _ := json.Marshal(result)
		if strings.Contains(string(raw), "private-") {
			t.Fatal("插件目录暴露了业务标识")
		}
		s, _ := store.LoadState(ctx)
		for action, allowed := range map[string]bool{"disable_plugin_package": disable, "remove_plugin_package": remove} {
			if err := checkPackageChange(s, domain.Task{TargetID: id, Action: action}); (err == nil) != allowed {
				t.Fatal("准入检查与预览不符", action, err)
			}
		}
	}
	check(2, 1, 0, 1, 1, 2, false, false)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Tasks[0].Status = "cancelled"
		s.PluginInstances = s.PluginInstances[:2]
		s.PluginInstances[0]["status"] = "stopped"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	check(2, 0, 0, 0, 1, 2, true, false)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginInstances = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	check(0, 0, 0, 0, 1, 0, true, false)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.AssetReferences = nil
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	check(0, 0, 0, 0, 0, 0, true, true)
}

func TestPackageImpactSeparatesVersionsAndRechecksReferencesBeforeRemoval(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	old, next := pluginTestPackage("1.0.0", []string{"echo"}), pluginTestPackage("1.1.0", []string{"echo"})
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.PluginPackages = []domain.Object{old, next}
		binding := plugins.HostBinding{Name: "source", AssetKind: "application", AssetID: "private-app", ObjectID: "private-object"}
		owner := domain.Object{"id": "private-instance", "pluginId": "example-echo", "packageId": old["id"], "serverId": "private-host", "status": "stopped", "retainedBindings": []plugins.HostBinding{binding}}
		s.PluginInstances = []domain.Object{owner}
		replaceInstanceReferences(s, owner, []plugins.HostBinding{binding})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	result, err := r.PluginPackages(ctx)
	if err != nil {
		t.Fatal(err)
	}
	impact := func(pkg domain.Object) domain.Object {
		return objectMapFromAny(findObject(objectSlice(result["items"]), stringValue(pkg["id"]))["removalImpact"])
	}
	if impact(old)["references"] != 1 || impact(old)["canRemove"] != false || impact(next)["references"] != 0 || impact(next)["canRemove"] != true {
		t.Fatal("重复计算绑定或将已知实例的占用转移给其他版本", impact(old), impact(next))
	}
	task, err := r.RemovePluginPackage(ctx, stringValue(next["id"]))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.AssetReferences = append(s.AssetReferences, domain.Object{"pluginId": "example-echo", "instanceId": "offline", "assetKind": "project", "assetId": "project"})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err = r.executePluginTask(ctx, task); err == nil || err.Error() != "PLUGIN_PACKAGE_IN_USE" {
		t.Fatal("未在执行前重检新出现的离线引用", err)
	}
}
