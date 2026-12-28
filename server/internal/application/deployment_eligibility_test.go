package application

import (
	"slices"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentEligibilitySeparatesBuildServiceAndCluster(t *testing.T) {
	state := domain.EmptyState()
	server := readinessServer("host", domain.Object{"ssh": true, "docker": true, "swarmStatus": "inactive"})
	state.Servers = []domain.Object{server}
	metrics := serverRuntimeMetrics(server)
	check := func(phase, action string, installed bool) {
		t.Helper()
		item := deploymentServerEligibility(state, "project", server, phase, "swarm", "")
		if item["eligible"] != (action == "") || stringValue(item["action"]) != action || (action == "build" || action == "instance" || action == "docker") && item["installed"] != installed {
			t.Fatalf("%s 期望引导 %s，实际为 %#v", phase, action, item)
		}
	}
	check("service", "instance", false)
	metrics["docker"] = false
	check("service", "docker", false)
	metrics["dockerStatus"] = "unavailable"
	check("service", "docker", true)
	delete(metrics, "dockerStatus")
	metrics["docker"] = true
	instance := domain.Object{"id": "deploy", "pluginId": "iquops-deploy", "serverId": "host", "status": "stopped"}
	state.PluginInstances = []domain.Object{instance}
	check("service", "instance", true)
	instance["status"], instance["requiresReauthorization"] = "running", true
	check("service", "instance", true)
	delete(instance, "requiresReauthorization")
	check("service", "", false)
	check("build", "build", false)
	check("swarm", "swarm", false)
	instance["config"] = domain.Object{"role": "build"}
	metrics["jenkinsStatus"] = "missing"
	check("build", "build", false)
	metrics["jenkinsStatus"] = "unavailable"
	check("build", "build", true)
	metrics["jenkins"], metrics["jenkinsBundleVersion"] = true, "v17-jenkins-example"
	check("build", "", false)
	if deploymentServerEligibility(state, "project", server, "build", "docker", "")["eligible"] != false {
		t.Fatal("单机 Docker 未核对构建器版本")
	}
	probe := domain.Object{"pluginId": "iquops-deploy", "instanceId": "deploy", "kind": "driver", "driver": "build", "state": "unavailable"}
	objectMapFromAny(server["health"])["checks"] = []domain.Object{{"details": probe}}
	check("build", "build", true)
	check("service", "", false)
	probe["driver"] = "container"
	check("service", "instance", true)
}

func TestDeploymentServiceSaveDoesNotRequireSwarmButReleaseDoes(t *testing.T) {
	runtime, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Applications = []domain.Object{{"id": "app", "projectId": domain.BuiltinProjectID}}
		for _, id := range []string{"one", "two"} {
			state.Servers = append(state.Servers, readinessServer(id, domain.Object{"ssh": true, "docker": true, "swarmStatus": "inactive"}))
		}
		state.PluginInstances = []domain.Object{{"pluginId": "iquops-deploy", "serverId": "one", "status": "running"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.UpsertApplicationConfig(ctx, "app", domain.Object{"sourceKind": "image", "runtimeKind": "swarm"}); err != nil {
		t.Fatal(err)
	}
	patch := domain.Object{"services": []domain.Object{{"slotKey": "a", "serviceName": "api-01", "serverId": "one"}, {"slotKey": "b", "serviceName": "api-02", "serverId": "two"}}}
	if _, err := runtime.UpsertApplicationConfig(ctx, "app", patch); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_NOT_RUNNING" {
		t.Fatal("漏过第二台服务器未安装部署实例", err)
	}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = append(state.PluginInstances, domain.Object{"pluginId": "iquops-deploy", "serverId": "two", "status": "running"})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.UpsertApplicationConfig(ctx, "app", patch); err != nil {
		t.Fatal("服务保存不应依赖管理节点", err)
	}
	config, err := runtime.UpsertApplicationConfig(ctx, "app", domain.Object{"deploymentManagerServerId": "one"})
	if err != nil {
		t.Fatal(err)
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	config["sourceConfig"] = domain.Object{"provider": "image"}
	if !slices.Contains(failedReadinessCodes(deploymentRuntimeReadiness(state, config)), "SWARM_NOT_INITIALIZED") {
		t.Fatal("Swarm 未就绪仍可发布")
	}
	state.PluginInstances = state.PluginInstances[:1]
	if err := deploymentPluginGuard(state, config); err == nil || err.Error() != "DEPLOYMENT_PLUGIN_NOT_RUNNING" {
		t.Fatal("任务执行未重新核对部署实例", err)
	}
}
