package application

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type dockerApplicationTestRemote struct {
	running   bool
	removed   bool
	commands  []string
	logOutput string
}

func (f *dockerApplicationTestRemote) Run(_ context.Context, command string, _ int) (string, bool, error) {
	f.commands = append(f.commands, command)
	switch {
	case strings.HasPrefix(command, "docker ps -aq"):
		if f.removed {
			return "", false, nil
		}
		return "container123\n", false, nil
	case strings.HasPrefix(command, "docker inspect ") && !strings.Contains(command, "--format"):
		container := dockerApplicationTestContainer(f.running)
		encoded, err := json.Marshal([]domain.Object{container})
		return string(encoded), false, err
	case strings.Contains(command, "docker stop --time"):
		f.running = false
		return "", false, nil
	case strings.Contains(command, "docker start") || strings.Contains(command, "docker restart"):
		f.running = true
		return "", false, nil
	case strings.Contains(command, "docker rm"):
		f.removed = true
		return "", false, nil
	default:
		return "", false, nil
	}
}

func (f *dockerApplicationTestRemote) RunLogs(_ context.Context, command string, _ int) (string, bool, error) {
	f.commands = append(f.commands, command)
	return f.logOutput, false, nil
}

func (f *dockerApplicationTestRemote) Close() error { return nil }

func dockerApplicationTestContainer(running bool) domain.Object {
	status := "exited"
	if running {
		status = "running"
	}
	return domain.Object{
		"Id": "container123", "Name": "/iquops-app-web",
		"Config": domain.Object{
			"Labels": domain.Object{
				"iquops.owner": "iquops", "iquops.application-id": "app_one", "iquops.runtime-kind": "docker",
				"iquops.service-slot": "web", "iquops.service-name": "app-web", "iquops.port.http": "http/8080",
			},
			"Env": []string{"PORT=8080"},
		},
		"State": domain.Object{
			"Running": running, "Status": status, "StartedAt": "2025-01-02T03:04:05Z",
			"Health": domain.Object{"Status": "healthy"},
		},
		"HostConfig":      domain.Object{"LogConfig": domain.Object{"Type": "json-file"}},
		"NetworkSettings": domain.Object{"Ports": domain.Object{"8080/tcp": []domain.Object{{"HostPort": "18080"}}}},
	}
}

func TestDockerApplicationInspectAndLogsReadContainerFacts(t *testing.T) {
	remote := &dockerApplicationTestRemote{running: true, logOutput: "2025-01-02T03:04:05Z ready\n"}
	input := ApplicationServiceInput{
		RuntimeKind: runtimeKindDocker, ApplicationID: "app_one", Server: domain.Object{"id": "server_one"},
		Services: []ApplicationServiceTarget{{ServiceSlotKey: "web", ServiceName: "app-web", Replicas: 1}},
	}
	executor := &SystemApplicationRuntimeExecutor{dial: func(context.Context, ApplicationServiceInput) (applicationServiceRemote, error) { return remote, nil }}
	snapshot, err := executor.Inspect(context.Background(), input)
	if err != nil || snapshot.RuntimeKind != runtimeKindDocker || snapshot.Status != "running" || len(snapshot.Services) != 1 {
		t.Fatalf("单机 Docker 运行态读取失败：snapshot=%#v err=%v", snapshot, err)
	}
	service := snapshot.Services[0]
	if service.HealthStatus != "healthy" || service.ServerID != "server_one" || service.RunningReplicas != 1 || numberValue(service.Ports[0]["publishedPort"]) != 18080 {
		t.Fatalf("容器健康状态或端口读取失败：%#v", service)
	}
	logs, err := executor.Logs(context.Background(), input, "web")
	if err != nil || len(logs.Items) != 1 || logs.Items[0].Source != runtimeKindDocker || logs.Items[0].Message != "ready" {
		t.Fatalf("单机 Docker 日志读取失败：logs=%#v err=%v", logs, err)
	}
	for _, command := range remote.commands {
		if strings.Contains(command, "docker service") || strings.Contains(command, "docker info") {
			t.Fatalf("Docker 运行态查询错误依赖了 Swarm：%s", command)
		}
	}
}

func TestDockerApplicationActionsWaitForContainerState(t *testing.T) {
	remote := &dockerApplicationTestRemote{running: true}
	executor := &SystemApplicationRuntimeExecutor{dial: func(context.Context, ApplicationServiceInput) (applicationServiceRemote, error) { return remote, nil }}
	input := ApplicationServiceInput{
		RuntimeKind: runtimeKindDocker, ApplicationID: "app_one", Server: domain.Object{"id": "server_one"},
		Services: []ApplicationServiceTarget{{ServiceSlotKey: "web", ServiceName: "app-web", Replicas: 1}},
	}
	snapshot, err := executor.Apply(context.Background(), input, "stop", false)
	if err != nil || snapshot.Status != "stopped" || snapshot.Services[0].RunningReplicas != 0 {
		t.Fatalf("单机 Docker 停止操作未等到实际状态：snapshot=%#v err=%v", snapshot, err)
	}
	snapshot, err = executor.Apply(context.Background(), input, "start", false)
	if err != nil || snapshot.Status != "running" || snapshot.Services[0].RunningReplicas != 1 {
		t.Fatalf("单机 Docker 启动操作未等到实际状态：snapshot=%#v err=%v", snapshot, err)
	}
}
