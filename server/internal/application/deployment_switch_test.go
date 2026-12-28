package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentSwitchKeepsServicesAndReferences(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Applications = []domain.Object{{"id": "app", "projectId": "project"}}
		for _, id := range []string{"a", "b"} {
			s.Servers = append(s.Servers, readinessServer(id, domain.Object{"ssh": true, "docker": true}))
			s.PluginInstances = append(s.PluginInstances, runningDeploymentInstance(id, "runtime"))
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	save := func(input domain.Object) domain.Object {
		t.Helper()
		got, err := r.UpsertApplicationConfig(ctx, "app", input)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	reject := func(input domain.Object, code string) {
		t.Helper()
		if _, err := r.UpsertApplicationConfig(ctx, "app", input); err == nil || err.Error() != code {
			t.Fatalf("预期拒绝 %s，得到 %v", code, err)
		}
	}
	services := []domain.Object{
		{"slotKey": "one", "serviceName": "web", "serverId": "a"},
		{"slotKey": "two", "serviceName": "api", "serverId": "b"},
		{"slotKey": "three", "serviceName": "jobs", "serverId": "b"},
	}
	save(domain.Object{
		"sourceKind": "image", "runtimeKind": "swarm", "services": services,
		"deploymentManagerServerId": "a", "swarmRuntime": domain.Object{"replicas": domain.Object{"two": 2}},
		"readiness":            domain.Object{"path": "/ready", "statusCodes": []int{200}},
		"environmentVariables": []domain.Object{{"key": "FLAG", "scope": "service", "serviceSlotKey": "two", "stage": "runtime", "valueSource": "plain_text", "plainValue": "on"}},
		"outputVariables":      []domain.Object{{"id": "web-port", "key": "PORT", "visibility": "project", "valueSource": "service_port", "serviceSlotKey": "one", "portName": "web"}},
	})
	reject(domain.Object{"runtimeKind": "docker", "services": services}, "APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED")
	switchToDocker := domain.Object{"sourceKind": "image", "runtimeKind": "docker"}
	cfg := save(switchToDocker)
	if cfg["deploymentManagerServerId"] != "" || cfg["swarmRuntime"] != nil || len(serviceServerIDs(cfg)) != 0 {
		t.Fatal("切换时不应继承多机分配或集群设置")
	}
	rows := objectSlice(cfg["services"])
	if len(rows) != len(services) {
		t.Fatal("切换后服务数量变化")
	}
	for i, row := range rows {
		if row["serverId"] != "" || row["slotKey"] != services[i]["slotKey"] || row["serviceName"] != services[i]["serviceName"] {
			t.Fatal("服务身份未保留或自动选择了目标", row)
		}
	}
	reject(domain.Object{"services": rows}, "APPLICATION_DEPLOYMENT_NODE_REQUIRED")
	cfg = save(domain.Object{"sourceConfig": domain.Object{"provider": "image", "image": "example/app:1"}})
	if objectSlice(cfg["environmentVariables"])[0]["serviceSlotKey"] != "two" || objectSlice(cfg["outputVariables"])[0]["serviceSlotKey"] != "one" || objectMapFromAny(cfg["readiness"])["path"] != "/ready" {
		t.Fatal("待选服务器时未保留变量、输出或健康检查")
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if failed := failedReadinessCodes(deploymentRuntimeReadiness(state, cfg)); len(failed) != 1 || failed[0] != "APPLICATION_DEPLOYMENT_NODE_REQUIRED" {
		t.Fatal("未选服务器时发布预检应只提示选择服务器", failed)
	}
	snapshot, err := r.ApplicationRuntime(ctx, "app")
	if err != nil || snapshot.Availability != "not_deployed" || snapshot.UnavailableReason != "APPLICATION_DEPLOYMENT_NODE_REQUIRED" {
		t.Fatal("待分配的服务应处于未部署状态", snapshot, err)
	}
	cfg = save(domain.Object{"runtimeKind": "swarm"})
	if len(objectSlice(cfg["services"])) != 3 || len(serviceServerIDs(cfg)) != 0 {
		t.Fatal("切回集群不能丢失待分配的服务")
	}
	for _, row := range rows {
		row["serverId"] = "b"
	}
	save(domain.Object{"services": rows})
	cfg = save(switchToDocker)
	if cfg["deploymentManagerServerId"] != "b" || len(objectSlice(cfg["services"])) != 3 {
		t.Fatal("原服务都在同一台服务器时应沿用该服务器")
	}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Applications[0]["deploymentLocation"] = domain.Object{"runtimeKind": "docker", "deploymentManagerServerId": "b", "deploymentClusterId": "docker:b"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	reject(domain.Object{"runtimeKind": "swarm"}, "APPLICATION_RUNTIME_UNINSTALL_REQUIRED")
	state, err = store.LoadState(ctx)
	if err != nil || state.ApplicationDeploymentConfigs[0]["runtimeKind"] != "docker" || state.ApplicationDeploymentConfigs[0]["deploymentManagerServerId"] != "b" {
		t.Fatal("切换被拒绝后不应改变原部署", err)
	}
}
