package application

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

func TestSharedEnvironmentSeparatesObservationFromOwnershipAndIncludesClusterUsers(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{
			{"id": "one", "health": domain.Object{"checkedAt": "observed", "metrics": domain.Object{"docker": true, "dockerVersion": "28.0.0", "swarm": true, "swarmClusterId": "cluster", "swarmRole": "manager", "swarmVerificationStatus": "verified"}}},
			{"id": "two", "health": domain.Object{"metrics": domain.Object{"docker": true, "swarm": true, "swarmClusterId": "cluster", "swarmRole": "worker"}}},
		}
		state.PluginInstances = []domain.Object{{"id": "peer-plugin", "serverId": "two", "pluginId": "iquops-frps", "packageId": "iquops-frps@1.0.0", "status": "stopped"}}
		state.Applications = []domain.Object{{"id": "app", "name": "示例应用"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"id": "cfg", "applicationId": "app", "deploymentManagerServerId": "two", "environmentVariables": []domain.Object{{"key": "PASSWORD", "plainValue": "never-expose"}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	before, _ := store.LoadState(ctx)
	result, err := r.ServerSharedEnvironment(ctx, "one")
	if err != nil {
		t.Fatal(err)
	}
	resources := objectSlice(result["resources"])
	if len(resources) != 2 || resources[0]["ownership"] != "observed" || len(objectSlice(resources[0]["users"])) != 0 || len(objectSlice(resources[1]["users"])) != 2 || len(objectSlice(resources[1]["members"])) != 2 {
		t.Fatal("共享范围或使用者归属错误", result)
	}
	raw, _ := json.Marshal(result)
	if objectMapFromAny(resources[1]["maintenance"])["canRemove"] != false || strings.Contains(string(raw), "never-expose") {
		t.Fatal("发现不代表允许维护，也不能泄漏业务配置")
	}
	after, _ := store.LoadState(ctx)
	if deploymentDigest(before) != deploymentDigest(after) {
		t.Fatal("共享环境查询写入了状态")
	}
	if _, err = r.ServerSharedEnvironment(ctx, "missing"); err == nil || err.Error() != "SERVER_NOT_FOUND" {
		t.Fatal("缺失服务器被接受", err)
	}
}

func TestSharedDockerRemovalKeepsStoppedPluginAndExternalResources(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{{"id": "plugin", "serverId": "srv_gateway", "pluginId": "iquops-deploy", "status": "stopped"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.validateDockerUninstall(ctx, "srv_gateway"); err == nil || err.Error() != "DOCKER_UNINSTALL_BLOCKED_PLUGIN" {
		t.Fatal("停用实例仍持有Docker引用", err)
	}
	for _, fixture := range []struct {
		containers, volumes, swarm string
		allowed                    bool
	}{{"old-container", "", "inactive", false}, {"", "important-volume", "inactive", false}, {"", "", "active", false}, {"", "", "inactive", true}} {
		dir := t.TempDir()
		fake := "#!/bin/sh\ncase \"$1 $2\" in\n'info --format') printf '%s' '" + fixture.swarm + "';;\n'ps -aq') printf '%s' '" + fixture.containers + "';;\n'volume ls') printf '%s' '" + fixture.volumes + "';;\nesac\n"
		if err := os.WriteFile(filepath.Join(dir, "docker"), []byte(fake), 0700); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command("sh", "-c", dockerRemovalReadinessScript())
		cmd.Env = append(os.Environ(), "PATH="+dir+":"+os.Getenv("PATH"))
		if err := cmd.Run(); (err == nil) != fixture.allowed {
			t.Fatal("远端外部资源没有阻断卸载", fixture, err)
		}
	}
}

func TestPluginEnvironmentConflictsDoNotInstallOrUpgradeHost(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	e := &deploymentDockerExecutor{readyAfterInstall: true}
	e.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "dockerVersion": "27.5.0", "swarm": true}}
	r.ServerRuntimeExecutor = e
	manifest := plugins.Manifest{ID: "example-plugin", EnvironmentRequirements: []plugins.EnvironmentRequirement{{Capability: "container.runtime", MinimumVersion: "28.0.0"}}}
	task := domain.Task{Action: "install_plugin", TargetKind: "server", TargetID: "srv_gateway"}
	input, err := r.serverRuntimeExecutionInput(ctx, task.TargetID, task)
	if err != nil {
		t.Fatal(err)
	}
	if err = r.preparePluginEnvironment(context.Background(), task, input, manifest); err == nil || err.Error() != "PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT" || e.installs != 0 {
		t.Fatal("版本冲突触发宿主变更", err, e.installs)
	}
}

func TestSharedEnvironmentKeepsLegacyServiceButExcludesStandaloneMonitor(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		r, store, ctx := newFrpRuntime(t)
		if err := store.MutateState(ctx, func(s *domain.State) error {
			s.Servers = []domain.Object{{"id": "server"}}
			s.PluginInstances = []domain.Object{{"id": "monitor", "pluginId": "iquops-health", "serverId": "server", "status": "stopped", "health": domain.Object{"runtimeKind": monitoringPluginRuntime, "legacyServiceRetained": legacy}}}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		s, _ := store.LoadState(ctx)
		for _, component := range []string{"docker", "swarm"} {
			if users := sharedEnvironmentUsers(s, []string{"server"}, component); (len(users) > 0) != legacy {
				t.Fatal("共享环境使用者未区分独立Agent和保留旧服务", component, legacy, users)
			}
		}
		if err := r.validateDockerUninstall(ctx, "server"); (err != nil) != legacy {
			t.Fatal("Docker维护引用不匹配实际运行资源", legacy, err)
		}
		if _, err := swarmUninstallReferenceImpact(s, "server", ""); (err != nil) != legacy {
			t.Fatal("Swarm维护引用不匹配实际运行资源", legacy, err)
		}
	}
}
