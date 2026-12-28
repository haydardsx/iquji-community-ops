package application

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestSharedEnvironmentProtectsPersistedDeploymentsWithoutProbes(t *testing.T) {
	const server = "srv_gateway"
	for _, test := range []struct {
		name, field, resource string
		location              domain.Object
	}{
		{"现场管理节点", "deploymentLocation", "app", domain.Object{"runtimeKind": "swarm", "deploymentManagerServerId": server}},
		{"旧服务配置", "runtimeSnapshot", "app", domain.Object{"config": domain.Object{"runtimeKind": "swarm", "services": []domain.Object{{"serverId": server, "config": "private-value"}}}}},
		{"缺失计划的保留服务", "deploymentGenerations", "old", domain.Object{"previous": domain.Object{"id": "old", "services": []domain.Object{{"serverId": server}}}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			executor := &fakeServerRuntimeExecutor{}
			r.ServerRuntimeExecutor = executor
			if err := store.MutateState(ctx, func(s *domain.State) error {
				s.Servers = append(s.Servers, domain.Object{"id": "other"})
				s.Applications = []domain.Object{{"id": "app", "name": "示例应用", test.field: test.location}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if _, err := r.executeUninstallDockerEngine(ctx, domain.Task{TargetKind: "server", TargetID: server, Action: "uninstall_docker_engine"}); err == nil || err.Error() != "DOCKER_UNINSTALL_BLOCKED_MANAGED_RESOURCE" || executor.uninstallDockerCalls != 0 {
				t.Errorf("持久化部署未阻断 Docker 卸载，远端调用 %d 次，错误 %v", executor.uninstallDockerCalls, err)
			}
			for _, component := range []string{"docker", "swarm"} {
				if impact, err := r.ServerRuntimeUninstallImpact(ctx, server, component); err == nil || impact["blocked"] != true {
					t.Errorf("现场引用未阻断 %s 预览 %v %v", component, impact, err)
				}
				if _, err := r.ServerRuntimeUninstallImpact(ctx, "other", component); err != nil {
					t.Errorf("无关服务器被阻断 %s %v", component, err)
				}
			}
			view, err := r.ServerSharedEnvironment(ctx, server)
			if err != nil {
				t.Fatal(err)
			}
			for _, resource := range objectSlice(view["resources"]) {
				users := objectSlice(resource["users"])
				if len(users) != 1 || users[0]["id"] != "app" || users[0]["resourceId"] != test.resource || users[0]["serverId"] != server {
					t.Errorf("现场使用者丢失 %v", resource)
				}
			}
			if raw, _ := json.Marshal(view); strings.Contains(string(raw), "private-value") {
				t.Fatal("泄漏了部署配置")
			}
		})
	}
}

func TestSharedEnvironmentBuildAloneDoesNotConsumeSwarm(t *testing.T) {
	s := domain.State{
		Servers:      []domain.Object{{"id": "builder"}, {"id": "manager"}},
		Applications: []domain.Object{{"id": "app", "deploymentGenerations": domain.Object{"previous": domain.Object{"id": "old"}}}},
		ReleasePlans: []domain.Object{
			{"id": "current", "applicationId": "app", "status": "building", "buildServerId": "builder", "deploymentManagerServerId": "manager"},
			{"id": "old", "applicationId": "app", "status": "succeeded", "buildSnapshot": domain.Object{"runtimeKind": "swarm", "buildServerId": "builder", "services": []domain.Object{{"serverId": "manager"}}}},
		},
	}
	if users := sharedEnvironmentUsers(s, []string{"builder"}, "docker"); len(users) != 2 {
		t.Fatal("构建服务器依赖丢失", users)
	}
	if users := sharedEnvironmentUsers(s, []string{"builder"}, "swarm"); len(users) != 0 {
		t.Fatal("仅参与构建被当成集群使用者", users)
	}
	if users := sharedEnvironmentUsers(s, []string{"manager"}, "swarm"); len(users) != 2 {
		t.Fatal("活动与保留代际的集群使用者丢失", users)
	}
}

func TestPluginEnvironmentStartRechecksHost(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &fakeServerRuntimeExecutor{}
	r.ServerRuntimeExecutor = executor
	task := domain.Task{Action: "start_plugin", TargetKind: "server", TargetID: "srv_gateway"}
	input, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		t.Fatal(err)
	}
	manifest := plugins.Manifest{ID: "example-provider", EnvironmentRequirements: []plugins.EnvironmentRequirement{{Capability: "container.runtime", MinimumVersion: "28.0.0"}, {Capability: "container.orchestration"}}}
	for _, test := range []struct {
		version, role, code string
		control             bool
	}{
		{"27.5.0", "manager", "PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT", true},
		{"28.0.0", "worker", "PLUGIN_SWARM_MANAGER_REQUIRED", false},
		{"28.0.0", "unknown", "PLUGIN_SWARM_MANAGER_REQUIRED", true},
		{"28.0.0", "manager", "PLUGIN_SWARM_MANAGER_REQUIRED", false},
		{"28.0.0", "manager", "", true},
	} {
		executor.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "dockerVersion": test.version, "swarm": true, "swarmRole": test.role, "swarmControlAvailable": test.control}}
		err = r.preparePluginEnvironment(ctx, task, input, manifest)
		if (err != nil) != (test.code != "") || err != nil && err.Error() != test.code {
			t.Errorf("启动前未核验共享环境 %v %v", test, err)
		}
	}
	executor.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "dockerVersion": "28.0.0", "swarm": true, "swarmRole": "manager", "swarmControlAvailable": true, "swarmVerificationStatus": "stale"}}
	if err := r.preparePluginEnvironment(ctx, task, input, manifest); err == nil || err.Error() != "PLUGIN_SWARM_MANAGER_REQUIRED" {
		t.Fatal("过期集群身份允许启动", err)
	}
	r.ServerRuntimeExecutor = nil
	for _, action := range []string{"stop_plugin", "uninstall_plugin", "invoke_plugin_action"} {
		task.Action = action
		if err := r.preparePluginEnvironment(ctx, task, input, manifest); err != nil {
			t.Fatal("清理或读取不应依赖环境探测", action, err)
		}
	}
}

func TestPluginEnvironmentProjectsRetainedAndUnknownDependencies(t *testing.T) {
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	s := domain.State{
		Servers:        []domain.Object{readinessServer("server", domain.Object{"docker": true, "swarm": true, "swarmClusterId": "cluster", "swarmVerificationStatus": "verified"})},
		PluginPackages: []domain.Object{pkg},
		PluginChoices:  map[string]string{packageChoiceKey(pkg): "disabled"},
	}
	for _, test := range []struct {
		name, pluginID, packageID, status string
		count                             int
	}{
		{"停用的外部插件", "example-echo", "example-echo@1.0.0", "ready", 2},
		{"丢失的外部插件包", "example-echo", "example-echo@0.9.0", "unknown", 0},
		{"不匹配的包", "example-echo", "iquops-deploy@1.0.0", "unknown", 0},
		{"旧实例无包标识", "iquops-deploy", "", "ready", 1},
		{"独立监控", "iquops-health", "", "", 0},
	} {
		t.Run(test.name, func(t *testing.T) {
			instance := domain.Object{"id": "instance", "pluginId": test.pluginID, "packageId": test.packageID, "serverId": "server", "status": "stopped", "health": domain.Object{"runtimeKind": monitoringPluginRuntime}}
			bindings := pluginEnvironmentBindings(s, instance)
			if len(bindings) != test.count {
				t.Fatal("实例依赖范围不准确", bindings)
			}
			for index, id := range []string{"server:server:docker", "cluster:cluster:swarm"} {
				component := []string{"docker", "swarm"}[index]
				if instanceUsesEnvironment(s, instance, component) != (index < test.count) {
					t.Fatalf("占用检查与实例依赖不一致 %s %v", component, bindings)
				}
				if index < test.count && (bindings[index]["resourceId"] != id || bindings[index]["status"] != test.status) {
					t.Fatal("未正确呈现共享环境或未知状态", bindings)
				}
			}
		})
	}
}

func TestPluginEnvironmentQueuedStartRejectsVersionDriftBeforeExecution(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	pkg := pluginTestPackage("1.0.0", []string{"echo"})
	manifest, err := pluginManifest(pkg)
	if err != nil {
		t.Fatal(err)
	}
	manifest.EnvironmentRequirements = []plugins.EnvironmentRequirement{{Capability: "container.runtime", BeforeVersion: "29.0.0"}, {Capability: "container.orchestration"}}
	pkg["manifest"] = pluginObject(manifest)
	if err = store.MutateState(ctx, func(s *domain.State) error {
		s.Servers[0]["health"] = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "dockerVersion": "28.0.0", "swarm": true}}
		s.PluginPackages = []domain.Object{pkg}
		s.PluginInstances = []domain.Object{{"id": "example", "pluginId": manifest.ID, "packageId": pkg["id"], "serverId": "srv_gateway", "version": manifest.Version, "permissions": []string{"echo"}, "config": domain.Object{}, "status": "stopped"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	executor := &fakePluginExecutor{}
	r.PluginExecutor = executor
	task, err := r.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "start_plugin", InstanceID: "example"})
	if err != nil {
		t.Fatal(err)
	}
	r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{probeResult: domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "dockerVersion": "29.0.0", "swarm": true, "swarmControlAvailable": true}}}
	if _, err = r.executePluginTask(ctx, task); err == nil || err.Error() != "PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT" || len(executor.inputs) != 0 {
		t.Fatal("执行前环境漂移未阻断插件启动", err)
	}
	instances, err := r.PluginInstances(ctx, "srv_gateway")
	if err != nil {
		t.Fatal(err)
	}
	instance := findObject(objectSlice(instances["items"]), "example")
	runtime := findObjectBy(objectSlice(instance["sharedDependencies"]), "capability", "container.runtime")
	if instance["status"] != "stopped" || runtime["status"] != "version_conflict" || runtime["beforeVersion"] != "29.0.0" {
		t.Fatal("冲突后实例及环境状态不准确", instance)
	}
}

func TestDeploymentPluginUninstallRechecksRetainedServiceAfterQueueing(t *testing.T) {
	for _, test := range []struct {
		name, field string
		value       domain.Object
	}{
		{"旧现场服务", "runtimeSnapshot", domain.Object{"services": []domain.Object{{"serverId": "srv_gateway"}}}},
		{"没有计划的旧代", "deploymentGenerations", domain.Object{"previous": domain.Object{"id": "old", "services": []domain.Object{{"serverId": "srv_gateway"}}}}},
		{"没有计划的待切换管理节点", "deploymentGenerations", domain.Object{"pending": domain.Object{"runtimeKind": "swarm", "id": "pending", "deploymentManagerServerId": "srv_gateway"}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			if err := store.MutateState(ctx, func(s *domain.State) error {
				s.PluginInstances = []domain.Object{{"id": "provider", "pluginId": "iquops-deploy", "packageId": "iquops-deploy@1.0.0", "version": "1.0.0", "serverId": "srv_gateway", "status": "stopped", "config": domain.Object{}}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			request := PluginOperationInput{Action: "uninstall_plugin", InstanceID: "provider"}
			queued, err := r.RequestPluginOperation(ctx, "srv_gateway", request)
			if err != nil {
				t.Fatal(err)
			}
			if err = store.MutateState(ctx, func(s *domain.State) error {
				s.Applications = []domain.Object{{"id": "deployment", test.field: test.value}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if _, err = r.RequestPluginOperation(ctx, "srv_gateway", request); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
				t.Error("已保留部署未阻断卸载申请", err)
			}
			if _, err = r.executePluginTask(ctx, queued); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
				t.Error("排队后新增的部署未阻断实例卸载", err)
			}
			s, err := store.LoadState(ctx)
			if err != nil || findObject(s.PluginInstances, "provider") == nil {
				t.Fatal("卸载阻断后实例丢失", err)
			}
			if err := deploymentPluginRemovalGuard(s, domain.Object{"pluginId": "iquops-deploy", "serverId": "other"}); err != nil {
				t.Fatal("无关实例被阻断", err)
			}
			if err := pluginLifecycleRemovalGuard(s, s.PluginInstances[0], "stop_plugin"); err != nil {
				t.Fatal("保留部署不应阻止停用", err)
			}
		})
	}
}

func TestTemplatePublicProviderReuseChecksManagerBeforeAction(t *testing.T) {
	for _, test := range []struct {
		field string
		value any
	}{
		{"swarmControlAvailable", false},
		{"swarmVerificationStatus", "stale"},
		{"docker", false},
		{"ssh", false},
		{"requiresReauthorization", true},
	} {
		t.Run(test.field, func(t *testing.T) {
			r, ctx, input := publisherFixture(t)
			executor := &fakePluginExecutor{}
			r.PluginExecutor = executor
			first := queuePublisher(t, r, ctx, input)
			runTemplateExampleTask(t, ctx, r, first, "succeeded")
			input.Name = "新版本"
			next := queuePublisher(t, r, ctx, input)
			step := objectSlice(objectMapFromAny(next.Payload["plan"])["plugins"])[0]
			if step["status"] != "reuse" {
				t.Fatal("同一模板未复用原实例")
			}
			if err := r.Store.MutateState(ctx, func(s *domain.State) error {
				if test.field == "requiresReauthorization" {
					s.PluginInstances[0][test.field] = test.value
				} else {
					serverRuntimeMetrics(s.Servers[0])[test.field] = test.value
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if _, err := r.PreviewTemplateInstall(ctx, "example-release", input); err == nil {
				t.Error("模板预览未阻断失效主机")
			}
			count := len(executor.inputs)
			runTemplateExampleTask(t, ctx, r, next, "failed")
			if len(executor.inputs) != count {
				t.Fatal("共享环境变化后仍调用了运行中的提供者")
			}
		})
	}
}
