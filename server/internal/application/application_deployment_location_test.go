package application

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestTCPOnlyDeploymentUsesManagerAndWorkerWithoutGateway(t *testing.T) {
	state := domain.EmptyState()
	state.Applications = []domain.Object{{"id": "database", "projectId": "project"}}
	for _, role := range []string{"manager", "worker"} {
		state.PluginInstances = append(state.PluginInstances, runningDeploymentInstance(role, "runtime"))
		state.Servers = append(state.Servers, readinessServer(role, domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": role, "swarmVerificationStatus": "verified", "swarmClusterId": "cluster-a"}))
	}
	cfg := domain.Object{"runtimeKind": "swarm", "applicationId": "database", "sourceConfig": domain.Object{"provider": "image"}, "deploymentManagerServerId": "manager", "services": []domain.Object{{"slotKey": "db", "serverId": "worker"}, {"slotKey": "db2", "serverId": "manager"}}, "containerConfig": domain.Object{"ports": []domain.Object{{"name": "db", "protocol": "tcp", "targetPort": 5432}}}}
	state.ApplicationDeploymentConfigs = []domain.Object{cfg}
	if failed := failedReadinessCodes(deploymentRuntimeReadiness(state, cfg)); len(failed) > 0 {
		t.Fatal("纯 TCP 应用无 HTTP 网关或构建机时被拦截", failed)
	}
	plan := domain.Object{"runtimeKind": "swarm", "applicationId": "database", "deploymentManagerServerId": "manager", "deploymentClusterId": "cluster-a"}
	if err := pinReleaseLocation(&state, plan); err != nil {
		t.Fatal(err)
	}
	for _, server := range state.Servers {
		serverRuntimeMetrics(server)["swarmClusterId"] = "cluster-b"
	}
	if failed := failedReadinessCodes(deploymentRuntimeReadiness(state, cfg)); !slices.Contains(failed, "APPLICATION_SWARM_CLUSTER_MISMATCH") {
		t.Fatal("管理节点重入其他集群后仍可向错误现场发布", failed)
	}
}

func TestRuntimeRejectsUnknownOrChangedClusterBeforeReportingMissingService(t *testing.T) {
	remote := &fakeApplicationRemote{run: func(command string) (string, bool, error) {
		if strings.HasPrefix(command, "docker info") {
			return `{"LocalNodeState":"active","ControlAvailable":true,"Cluster":{"ID":"cluster-b"}}`, false, nil
		}
		if strings.HasPrefix(command, "docker service ls") {
			return "", false, nil
		}
		t.Fatal("查询空服务时执行了额外命令")
		return "", false, nil
	}}
	_, err := inspectApplicationServices(context.Background(), remote, ApplicationServiceInput{RuntimeKind: runtimeKindSwarm, ApplicationID: "app", ClusterID: "cluster-a"})
	if err == nil || err.Error() != "APPLICATION_SWARM_CLUSTER_MISMATCH" {
		t.Fatal("空服务响应掩盖了现场身份异常", err)
	}
}

func TestEmptyDeploymentDoesNotChooseRuntimeOrTarget(t *testing.T) {
	cfg := defaultDeploymentConfig("app")
	container := objectMapFromAny(cfg["containerConfig"])
	port := objectSlice(container["ports"])[0]
	if port["name"] != "web" || port["protocol"] != "http" || port["targetPort"] != 80 || port["publishedPort"] != nil || cfg["runtimeKind"] != nil || cfg["deploymentManagerServerId"] != "" || len(objectSlice(cfg["services"])) != 0 || cfg["swarmRuntime"] != nil {
		t.Fatal("新应用端口或部署节点默认值错误")
	}
}
