package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestUnassignedServiceDoesNotRetainManager(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.Applications = []domain.Object{{"id": "app", "projectId": "project"}}
		state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app", "runtimeKind": "swarm", "deploymentManagerServerId": "manager", "services": []domain.Object{}}}
		state.Servers = []domain.Object{readinessServer("manager", domain.Object{"docker": true, "ssh": true})}
		state.PluginInstances = []domain.Object{runningDeploymentInstance("manager", "runtime")}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	cfg, err := r.UpsertApplicationConfig(ctx, "app", domain.Object{"readiness": domain.Object{"path": "/ok", "statusCodes": []int{200}}})
	if err != nil || cfg["deploymentManagerServerId"] != "" {
		t.Fatal("无服务时的管理节点阻断独立保存", cfg, err)
	}
	if _, err := r.UpsertApplicationConfig(ctx, "app", domain.Object{"deploymentManagerServerId": "manager"}); err == nil || err.Error() != "DEPLOYMENT_MANAGER_NOT_IN_SERVICES" {
		t.Fatal("应拒绝服务集合外的管理节点", err)
	}
	cfg, err = r.UpsertApplicationConfig(ctx, "app", domain.Object{"services": []domain.Object{{"slotKey": "slot", "serviceName": "api", "serverId": "manager"}}})
	if err != nil || cfg["deploymentManagerServerId"] != "" || objectMapFromAny(cfg["readiness"])["path"] != "/ok" {
		t.Fatal("保存服务不应推断 Swarm 管理节点或覆盖探测路径", cfg, err)
	}
}

func TestReleasePolicyRoundTripForBothRuntimes(t *testing.T) {
	for _, kind := range []string{"docker", "swarm"} {
		t.Run(kind, func(t *testing.T) {
			r, store, ctx := newTaskTestRuntime(t)
			if err := store.MutateState(ctx, func(state *domain.State) error {
				state.Applications = []domain.Object{{"id": "app", "projectId": "project"}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			save := func(patch domain.Object) domain.Object {
				t.Helper()
				cfg, err := r.UpsertApplicationConfig(ctx, "app", patch)
				if err != nil {
					t.Fatal(err)
				}
				return cfg
			}
			save(domain.Object{"runtimeKind": kind, "sourceKind": "image"})
			save(domain.Object{"readiness": domain.Object{"path": "/health", "statusCodes": []int{200, 204}}})
			cfg := save(domain.Object{"releaseStrategy": "continuous", "coexistenceConfirmed": true})
			build := releasePlanBuildSnapshot(domain.Object{"id": "app"}, cfg)
			runtime := releasePlanRuntimeConfig(domain.Object{"buildSnapshot": build})
			manifest, _ := deploymentConfigSnapshot(domain.EmptyState(), cfg)
			for _, item := range []domain.Object{cfg, build, runtime, manifest, deploymentRuntime(runtime)} {
				if !generationRelease(item) || item["coexistenceConfirmed"] != true || objectMapFromAny(item["readiness"])["path"] != "/health" || objectMapFromAny(item["swarmRuntime"])["readiness"] != nil {
					t.Fatal("公共策略在快照流转时丢失或进入了集群参数", item)
				}
			}
			if _, err := r.UpsertApplicationConfig(ctx, "app", domain.Object{"readiness": nil}); err == nil || err.Error() != "APPLICATION_READINESS_REQUIRED" {
				t.Fatal("双代发布不可清空健康检查", err)
			}
			if _, err := r.UpsertApplicationConfig(ctx, "app", domain.Object{"swarmRuntime": domain.Object{"releaseStrategy": "maintenance"}}); err == nil {
				t.Fatal("不再接受 Swarm 内的发布策略")
			}
			save(domain.Object{"releaseStrategy": "maintenance", "coexistenceConfirmed": false})
			cfg = save(domain.Object{"readiness": nil})
			if _, ok := cfg["readiness"]; ok {
				t.Fatal("没有清除健康检查")
			}
		})
	}
}
