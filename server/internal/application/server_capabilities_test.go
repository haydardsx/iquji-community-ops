package application

import (
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestServerHealthGroupsActualChecksByInstalledPlugin(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{{"id": "runtime", "serverId": "srv_gateway", "pluginId": "iquops-deploy", "packageId": "iquops-deploy@1.0.0", "status": "running"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	checkedAt := "2026-10-30T01:02:03Z"
	if err := runtime.applyServerRuntimeProbe(ctx, "srv_gateway", domain.Object{
		"checkedAt": checkedAt, "metrics": domain.Object{"ssh": true, "docker": false},
		"checks": []domain.Object{{"name": "ssh", "status": "success", "summary": "SSH reachable"}, {"name": "docker", "status": "danger", "summary": "REMOTE_DOCKER_UNAVAILABLE"}, {"name": "traefik", "status": "skipped", "summary": "TRAEFIK_NOT_INSTALLED"}},
	}); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		response, err := runtime.ServerHealth(ctx, "srv_gateway")
		if err != nil {
			t.Fatal(err)
		}
		health := objectMapFromAny(response["serverHealth"])
		report := response["process"].(domain.CheckReport)
		if health["checkedAt"] != checkedAt || len(report.Checks) != 3 || report.Decision.Allowed {
			t.Fatal("插件诊断丢失真实故障或包含未安装组件")
		}
		if report.Checks[2].Details["pluginId"] != "iquops-deploy" || report.Checks[2].Details["driver"] != "container" || report.Checks[2].ObservedAt != checkedAt {
			t.Fatal("驱动诊断未保留归属和探测时间")
		}
	}
}

func TestServerResourceSummaryUsesActualReferences(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "srv_empty"}, {"id": "srv_used"}}
		state.Projects = []domain.Object{{"id": "prj_one", "name": "One"}, {"id": "prj_other", "name": "Other"}}
		state.Applications = []domain.Object{{"id": "app_used", "projectId": "prj_one"}, {"id": "app_unused", "projectId": "prj_one"}, {"id": "app_other", "projectId": "prj_other"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app_used", "placement": domain.Object{"eligibleServerIds": []string{"srv_used"}}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	empty, err := runtime.ServerResources(ctx, "srv_empty")
	if err != nil || len(objectSlice(empty["projects"])) != 0 || len(objectSlice(empty["applications"])) != 0 {
		t.Fatal("server without references returned an unexpected resource summary")
	}
	used, err := runtime.ServerResources(ctx, "srv_used")
	if err != nil || len(objectSlice(used["projects"])) != 1 || len(objectSlice(used["applications"])) != 1 || objectSlice(used["applications"])[0]["id"] != "app_used" {
		t.Fatal("server resource summary is missing a referenced application or project")
	}
}

func TestServerPlatformPatchPreservesDetectedFacts(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Servers = []domain.Object{{"id": "srv_one", "platformProfile": domain.Object{"osId": "debian", "osVersion": "13", "detectedAt": "earlier", "packageManager": "apt"}}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	updated, err := runtime.UpdateObject(ctx, "servers", "srv_one", domain.Object{"platformProfile": domain.Object{"dockerRepoMirror": "official"}})
	if err != nil {
		t.Fatal(err)
	}
	profile := objectMapFromAny(updated["platformProfile"])
	if profile["osId"] != "debian" || profile["detectedAt"] != "earlier" || profile["dockerRepoMirror"] != "official" {
		t.Fatal("platform patch replaced detected facts")
	}
}

func TestServerProbeOnlyReadsInstalledPluginDrivers(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.PluginInstances = []domain.Object{
			{"id": "runtime", "serverId": "managed", "pluginId": "iquops-deploy", "status": "running"},
			{"id": "gateway", "serverId": "other", "pluginId": "iquops-tinyslb", "status": "running"},
			{"id": "paused", "serverId": "managed", "pluginId": "iquops-frps", "status": "stopped"},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	components, err := runtime.managedProbeComponents(ctx, "managed")
	if err != nil || !components["docker"] || components["traefik"] || components["frps"] || components["jenkins"] {
		t.Fatal("探测越过插件和服务器范围", components, err)
	}
	client, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
		if strings.Contains(command, "docker") || strings.Contains(command, "systemctl is-active") || strings.Contains(command, "frps") {
			t.Errorf("未安装插件时探测了组件: %s", command)
		}
		return "", 1
	})
	defer client.Close()
	result, err := NewSystemServerRuntimeExecutor().ProbeServerRuntime(ctx, ServerRuntimeExecutionInput{Server: server, SSHKey: key, ProbeComponents: map[string]bool{}})
	if err != nil {
		t.Fatal(err)
	}
	for _, check := range objectSlice(result["checks"]) {
		if check["name"] != "ssh" && check["name"] != "platform" {
			t.Fatal("基础探测混入组件检查")
		}
	}
}
