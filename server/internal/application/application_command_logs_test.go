package application

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestLogQueryUsesOnlyRequestedRunningReplica(t *testing.T) {
	snapshot := ApplicationRuntimeSnapshot{Services: []ApplicationServiceState{{ServiceSlotKey: "web", ServiceID: "service_demo", Tasks: []ApplicationServiceTask{{ID: "replica_demo", Status: "running", NodeID: "node_demo", ServerID: "server_demo"}}}}}
	target, err := applicationLogTarget(snapshot, "app_demo", "web", "replica_demo")
	if err != nil || target.ServiceID != "service_demo" {
		t.Fatal("没有选中指定副本")
	}
	for _, slot := range []string{"other", ""} {
		if _, err := applicationLogTarget(snapshot, "app_demo", slot, "replica_demo"); err == nil {
			t.Fatal("接受了其他服务的副本")
		}
	}
	for _, test := range []struct{ id, diagnostic string }{
		{"replaced", "APPLICATION_LOG_REPLICA_CHANGED"},
		{"", "APPLICATION_LOG_REPLICA_REQUIRED"},
	} {
		if _, err := applicationLogTarget(snapshot, "app_demo", "web", test.id); err == nil || err.Error() != test.diagnostic {
			t.Fatal("运行副本的选择诊断错误", err)
		}
	}
	snapshot.Services[0].Tasks[0].Status = "stopped"
	for _, task := range []string{"", "replica_demo"} {
		if _, err := applicationLogTarget(snapshot, "app_demo", "web", task); err == nil || err.Error() != "APPLICATION_LOG_NO_RUNNING_REPLICA" {
			t.Fatal("未报告服务无运行副本", err)
		}
	}
}

func TestDockerLogQueryTargetsTheConfiguredContainer(t *testing.T) {
	id := strings.Repeat("a", 64)
	snapshot := ApplicationRuntimeSnapshot{
		RuntimeKind: runtimeKindDocker, DeploymentManagerServerID: "server_demo",
		Services: []ApplicationServiceState{{
			ServiceSlotKey: "web", ServiceID: id,
			Tasks: []ApplicationServiceTask{{ID: id, Status: "running", ServerID: "server_demo"}},
		}},
	}
	target, err := applicationLogTarget(snapshot, "app_demo", "web", id)
	if err != nil || target.TaskID != id || target.NodeID != "" {
		t.Fatalf("单机 Docker 日志目标错误：target=%#v err=%v", target, err)
	}
	remote := &applicationLogTestRemote{
		fakeApplicationRemote: &fakeApplicationRemote{run: func(command string) (string, bool, error) {
			if command != "docker exec "+id+" timeout --help" {
				t.Fatalf("单机 Docker 日志不应查找 Swarm 副本：%s", command)
			}
			return "timeout", false, nil
		}},
		read: func(_ context.Context, command string, _ int) (string, bool, error) {
			if !strings.HasPrefix(command, "docker exec "+id+" timeout -s KILL ") {
				t.Fatalf("日志命令未使用选中的容器：%s", command)
			}
			return "2025-01-02T03:04:05Z ready", false, nil
		},
	}
	result := ApplicationServiceLogs{}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := runApplicationLogCommand(ctx, remote, target, "web", []string{"reader"}, nil, &result); err != nil {
		t.Fatalf("单机 Docker 容器日志读取失败：%v", err)
	}
}

func TestLogCommandKeepsArgumentsAndRedactsOutput(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	id := strings.Repeat("a", 64)
	remote := &applicationLogTestRemote{fakeApplicationRemote: &fakeApplicationRemote{run: func(command string) (string, bool, error) {
		if strings.HasPrefix(command, "docker ps ") {
			return id, false, nil
		}
		if command == "docker exec "+id+" timeout --help" {
			return "timeout", false, nil
		}
		return "", false, errors.New("unexpected")
	}}, read: func(_ context.Context, command string, limit int) (string, bool, error) {
		if !strings.HasSuffix(command, "'reader' '' 'a b' 'a b'") || !strings.HasPrefix(command, "docker exec "+id+" timeout -s KILL ") || limit != applicationLogMaxBytes {
			t.Fatal("日志查询未按原参数或限制执行")
		}
		return "example-material", false, nil
	}}
	result := ApplicationServiceLogs{}
	err := runApplicationLogCommand(ctx, remote, TerminalTarget{TaskID: "replica_demo", ServiceID: "service_demo", NodeID: "node_demo"}, "main", []string{"reader", "", "a b", "a b"}, []string{"example-material"}, &result)
	if err != nil || len(result.Items) != 1 || result.Items[0].Message == "example-material" || result.Items[0].Source != "application" {
		t.Fatal("应用日志来源或脱敏错误", err)
	}
}
