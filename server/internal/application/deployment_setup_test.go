package application

import (
	"context"
	"encoding/json"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestDeploymentSetupPersistsRuntimeAndSourceSeparately(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Applications = []domain.Object{{"id": "single", "projectId": "project"}, {"id": "cluster", "projectId": "project"}, {"id": "blocked", "projectId": "project"}}
		s.Servers = []domain.Object{
			readinessServer("docker", domain.Object{"ssh": true, "docker": true}),
			readinessServer("offline", domain.Object{"ssh": true, "docker": false}),
			readinessServer("manager", domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmClusterId": "cluster-one", "swarmVerificationStatus": "verified"}),
			readinessServer("worker", domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "worker", "swarmClusterId": "cluster-one", "swarmVerificationStatus": "verified"}),
			readinessServer("foreign", domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "worker", "swarmClusterId": "cluster-two", "swarmVerificationStatus": "verified"}),
		}
		for _, id := range []string{"docker", "manager", "worker", "foreign", "offline"} {
			s.PluginInstances = append(s.PluginInstances, runningDeploymentInstance(id, "runtime"))
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	service := func(slot, server string) domain.Object {
		return domain.Object{"slotKey": slot, "serviceName": "test-" + slot, "serverId": server}
	}
	save := func(id string, patch domain.Object) domain.Object {
		t.Helper()
		cfg, err := r.UpsertApplicationConfig(ctx, id, patch)
		if err != nil {
			t.Fatal(err)
		}
		return cfg
	}
	blocked := func(id string, patch domain.Object) {
		t.Helper()
		if _, err := r.UpsertApplicationConfig(ctx, id, patch); err == nil {
			t.Fatal("无效配置通过保存", patch)
		}
	}
	blocked("blocked", domain.Object{"runtimeKind": "kubernetes", "sourceKind": "image"})
	for _, tc := range []struct{ id, kind string }{{"single", "docker"}, {"cluster", "swarm"}} {
		cfg := save(tc.id, domain.Object{"sourceKind": "image", "runtimeKind": tc.kind})
		if cfg["runtimeKind"] != tc.kind || cfg["sourceConfig"] != nil || len(objectSlice(cfg["services"])) != 0 {
			t.Fatal("保存方案时不应填入来源详情或服务")
		}
		blocked(tc.id, domain.Object{"services": []domain.Object{service("web", "offline")}})
		blocked(tc.id, domain.Object{"sourceConfig": domain.Object{"provider": "git", "repositoryUrl": "https://example.test/sample.git"}})
		services := []domain.Object{service("web", "docker"), service("api", "docker")}
		if tc.kind == "swarm" {
			save(tc.id, domain.Object{"services": services})
			save(tc.id, domain.Object{"environmentVariables": []domain.Object{{"key": "FLAG", "scope": "service", "stage": "runtime", "serviceSlotKey": "web", "plainValue": "on", "valueSource": "plain_text"}}})
			blocked(tc.id, domain.Object{"services": []domain.Object{service("api", "docker")}})
			services = []domain.Object{service("web", "manager"), service("api", "foreign")}
			save(tc.id, domain.Object{"services": services})
			blocked(tc.id, domain.Object{"deploymentManagerServerId": "worker"})
			cfg = save(tc.id, domain.Object{"deploymentManagerServerId": "manager", "swarmRuntime": domain.Object{"replicas": domain.Object{"web": 2}}})
			state, _ := store.LoadState(ctx)
			if !containsString(failedReadinessCodes(deploymentRuntimeReadiness(state, cfg)), "SWARM_CLUSTER_MISMATCH") {
				t.Fatal("不同集群未阻断发布")
			}
			services[1]["serverId"] = "worker"
			services[0]["serviceName"] = "renamed"
		} else {
			blocked(tc.id, domain.Object{"services": []domain.Object{service("one", "docker"), service("two", "worker")}})
		}
		save(tc.id, domain.Object{"services": services})
		cfg = save(tc.id, domain.Object{"sourceConfig": domain.Object{"provider": "image", "image": "example/app:1"}})
		if len(objectSlice(cfg["services"])) != 2 {
			t.Fatal("分区保存丢失服务")
		}
		if tc.kind == "swarm" && (objectSlice(cfg["environmentVariables"])[0]["serviceSlotKey"] != "web" || numberOrDefault(objectMapFromAny(objectMapFromAny(cfg["swarmRuntime"])["replicas"])["web"], 0) != 2) {
			t.Fatal("服务改名后变量或副本引用丢失")
		}
		state, err := store.LoadState(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if failed := failedReadinessCodes(deploymentRuntimeReadiness(state, cfg)); len(failed) > 0 {
			t.Fatal("运行预检未通过", failed)
		}
	}
}

func TestDockerGitReleaseUsesContainerMaterialWithoutSwarm(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	server := findObject(state.Servers, "srv_gateway")
	server["health"] = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "jenkins": true, "jenkinsBundleVersion": "v18-jenkins-2.568.1"}}
	app := domain.Object{"id": "dep_web", "projectId": "project"}
	state.Applications = []domain.Object{app}
	cfg := domain.Object{"applicationId": "dep_web", "sourceKind": "git", "runtimeKind": "docker", "deploymentManagerServerId": "srv_gateway", "buildServerId": "srv_gateway",
		"sourceConfig": domain.Object{"provider": "git", "repositoryUrl": "https://example.test/sample.git", "ref": "main", "refType": "branch", "jenkinsfilePath": "Jenkinsfile", "sourcePath": "."},
		"services":     []domain.Object{{"slotKey": "web", "serviceName": "web", "serverId": "srv_gateway"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "web", "targetPort": 80, "protocol": "http"}, {"name": "api", "targetPort": 8080, "protocol": "http", "publishedPort": 18080}}}}
	state.PluginInstances = []domain.Object{runningDeploymentInstance("srv_gateway", "build")}
	state.ApplicationDeploymentConfigs = []domain.Object{cfg}
	plan, err := newApplicationReleasePlan(&state, "dep_web", nil)
	if err != nil {
		t.Fatal(err)
	}
	materials, err := r.trustedJenkinsMaterials(ctx, state, plan)
	if err != nil {
		t.Fatal(err)
	}
	service := objectSlice(materials["services"])[0]
	body := objectMapFromAny(service["containerSpec"])
	bindings := objectMapFromAny(objectMapFromAny(body["HostConfig"])["PortBindings"])
	if service["deploymentSpec"] != nil || service["containerName"] != "iquops-dep_web-web" || materials["runtimeKind"] != "docker" || materials["clusterId"] != "docker:srv_gateway" || !dockerContainerOwnedBy(domain.Object{"Config": body}, "dep_web", "web") {
		t.Fatal("单机部署仍依赖集群身份或发布材料不完整")
	}
	if len(bindings) != 1 || objectSlice(bindings["8080/tcp"])[0]["HostPort"] != "18080" {
		t.Fatal("只应发布明确填写的端口")
	}
}

func TestDockerApplicationCancelledReleaseRestoresOriginalState(t *testing.T) {
	for _, tc := range []struct {
		name             string
		running, renamed bool
	}{
		{"恢复运行容器", true, true}, {"保留停止状态", false, true}, {"改名失败恢复运行", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var started, renamed, removed atomic.Bool
			client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
				switch {
				case strings.HasPrefix(command, "docker inspect "):
					container := dockerApplicationTestContainer(false)
					container["Id"] = "original"
					if tc.renamed && !strings.Contains(command, "backup") {
						container["Id"] = "candidate"
						objectMapFromAny(objectMapFromAny(container["Config"])["Labels"])["iquops.release-plan"] = "plan"
					}
					encoded, _ := json.Marshal([]domain.Object{container})
					return string(encoded), 0
				case strings.HasPrefix(command, "docker rm ") && strings.Contains(command, "candidate"):
					removed.Store(true)
				case strings.HasPrefix(command, "docker rename ") && strings.Contains(command, "original"):
					renamed.Store(true)
				case strings.HasPrefix(command, "docker start ") && strings.Contains(command, "original"):
					started.Store(true)
				default:
					return "", 1
				}
				return "", 0
			})
			ctx, cancel := context.WithCancel(context.Background())
			cancel()
			item := dockerReleaseService{config: domain.Object{"slotKey": "web"}, candidate: "web", backup: "backup", previousID: "original", wasRunning: tc.running}
			if err := restoreDockerReleaseServices(ctx, containerPeer{client: client}, "app_one", "plan", []dockerReleaseService{item}); err != nil {
				t.Fatal(err)
			}
			if started.Load() != tc.running || renamed.Load() != tc.renamed || removed.Load() != tc.renamed {
				t.Fatalf("未恢复先前状态，启动 %v 改名 %v 删除候选 %v", started.Load(), renamed.Load(), removed.Load())
			}
		})
	}
}
