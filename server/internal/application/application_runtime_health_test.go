package application

import (
	"context"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestRuntimeHealthUsesActivePlanAndRealServiceNode(t *testing.T) {
	for _, kind := range []string{runtimeKindDocker, runtimeKindSwarm} {
		t.Run(kind, func(t *testing.T) {
			r, store, ctx := newTaskTestRuntime(t)
			_, server, key := runtimeProbeSSH(t, func(cmd string) (string, uint32) {
				if !strings.Contains(cmd, "nsenter") || !strings.Contains(cmd, "'/published'") || !strings.Contains(cmd, ":8080") || strings.Contains(cmd, "--retry") {
					t.Error("运行检查未沿用已发布的服务探测配置")
				}
				if kind == runtimeKindDocker {
					if !strings.Contains(cmd, "iquops-app-app") || strings.Contains(cmd, "swarm") || !strings.Contains(cmd, "set -- 'container_a'") {
						t.Error("单机运行状态应只探测自身容器")
					}
					return "204", 0
				}
				if !strings.Contains(cmd, "com.docker.swarm.service.id=container_a") || !strings.Contains(cmd, "app-network") {
					t.Error("集群检查未按当前服务和网络定位")
				}
				return "204\n503", 0
			})
			node := setupAdoptionSSH(t, ctx, r, server, key)
			ctx = r.WithServerConnections(ctx)
			manager := node
			replicas := 1
			if kind == runtimeKindSwarm {
				manager, replicas = "manager", 2
			}
			if err := store.MutateState(ctx, func(state *domain.State) error {
				if manager != node {
					state.Servers = append(state.Servers, domain.Object{"id": manager, "secretAssetIds": state.Servers[0]["secretAssetIds"]})
				}
				state.Applications = []domain.Object{{"id": "app", "deploymentGenerations": domain.Object{"current": domain.Object{"id": "rel"}}}}
				state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app", "runtimeKind": kind, "deploymentManagerServerId": manager, "readiness": domain.Object{"path": "/draft"}}}
				build := domain.Object{
					"runtimeKind": kind, "readiness": domain.Object{"path": "/published", "statusCodes": []int{204}},
					"containerConfig": domain.Object{"ports": []domain.Object{{"protocol": "http", "targetPort": 8080}}},
				}
				if kind == runtimeKindSwarm {
					build["swarmRuntime"] = domain.Object{"overlayNetwork": "app-network"}
				}
				state.ReleasePlans = []domain.Object{{"id": "rel", "applicationId": "app", "buildSnapshot": build}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			service := ApplicationServiceState{ServiceID: "container_a", ServerID: node, DesiredReplicas: replicas, RunningReplicas: replicas}
			for range replicas {
				service.Tasks = append(service.Tasks, ApplicationServiceTask{ServerID: node, Status: "running"})
			}
			r.ApplicationRuntimeExecutor = &fakeApplicationRuntimeExecutor{snapshot: ApplicationRuntimeSnapshot{
				RuntimeKind: kind, Availability: "available", Status: "running", CheckedAt: domain.Now(), Services: []ApplicationServiceState{service},
			}}
			snapshot, err := r.ApplicationRuntime(ctx, "app")
			if err != nil || len(snapshot.Services) != 1 {
				t.Fatal(snapshot, err)
			}
			wantStatus, wantHealth := "running", "healthy"
			if kind == runtimeKindSwarm {
				wantStatus, wantHealth = "degraded", "unhealthy"
			}
			state, err := store.LoadState(ctx)
			if err != nil || snapshot.Status != wantStatus || snapshot.Services[0].HealthStatus != wantHealth || findObject(state.Applications, "app")["status"] != wantStatus {
				t.Fatalf("健康状态未同步到查询和持久记录，快照为 %#v，错误为 %v", snapshot, err)
			}
		})
	}
}

func TestRuntimeReadinessNeverRunsOnDockerLogLookup(t *testing.T) {
	remote := &dockerApplicationTestRemote{running: true}
	input := ApplicationServiceInput{
		RuntimeKind: runtimeKindDocker, ApplicationID: "app_one", Server: domain.Object{"id": "server_one"},
		Readiness: domain.Object{"path": "/ready", "statusCodes": []int{204}},
		Ports:     []domain.Object{{"protocol": "http", "targetPort": 8080}},
	}
	if _, err := dockerApplicationLogs(context.Background(), remote, input, "web"); err != nil {
		t.Fatal(err)
	}
	for _, cmd := range remote.commands {
		if strings.Contains(cmd, "nsenter") || strings.Contains(cmd, "curl") {
			t.Fatal("查询日志不应触发 HTTP 健康检查")
		}
	}
}
