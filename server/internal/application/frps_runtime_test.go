package application

import (
	"context"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestManagedFrpsContainerProbeChecksOwnershipAndState(t *testing.T) {
	const labels = `{"iquops.owner":"iquops","iquops.component":"frps","iquops.lifecycle":"persistent","iquops.serverId":"server","iquops.tunnelRunId":"run_example","iquops.tunnelId":"tunnel_example"}`
	container, err := probeManagedFrpsContainer(func(command string) (string, error) {
		if strings.HasPrefix(command, "docker container ls") {
			return "container_example|iquops-frps-node-server", nil
		}
		if strings.HasPrefix(command, "docker container inspect --format") {
			return labels + "\nrunning\nregistry.example.test/frps:v1", nil
		}
		t.Fatalf("unexpected container probe command %s", command)
		return "", nil
	}, "server")
	if err != nil || !container.installed() || container.RunID != "run_example" || container.TunnelID != "tunnel_example" {
		t.Fatalf("managed container probe failed: %#v %v", container, err)
	}
	_, err = probeManagedFrpsContainer(func(command string) (string, error) {
		if strings.HasPrefix(command, "docker container ls") {
			return "container_example|iquops-frps-node-server", nil
		}
		return strings.Replace(labels, `"iquops.owner":"iquops"`, `"iquops.owner":"other"`, 1) + "\ncreated\nregistry.example.test/frps:v1", nil
	}, "server")
	if err == nil || err.Error() != "FRPS_CONTAINER_OWNERSHIP_MISMATCH" {
		t.Fatal("container with mismatched labels was adopted")
	}
}

func TestManagedFrpsContainerCommandsUseStandaloneDocker(t *testing.T) {
	create := managedFrpsContainerCreateCommand("server", "registry.example.test/frps:v1")
	for _, expected := range []string{"docker container create", "--name 'iquops-frps-node-server'", "iquops.serverId=server", "iquops.lifecycle=persistent"} {
		if !strings.Contains(create, expected) {
			t.Fatalf("container creation lacks %q", expected)
		}
	}
	for _, forbidden := range []string{"docker service", "--publish", "--network"} {
		if strings.Contains(create, forbidden) {
			t.Fatalf("idle container creation unexpectedly includes %q", forbidden)
		}
	}
	input := FrpTunnelExecutionInput{
		Server: domain.Object{"id": "server"},
		Run:    domain.FrpTunnelRun{ID: "run_example", TunnelID: "tunnel_example", FrpsBindPort: 7000, RemoteDir: "/opt/iquops/tunnels/run_example", Mappings: []domain.FrpTunnelMapping{{Name: "web", FrpsProxyPort: 8080}}},
	}
	run := managedFrpsContainerRunCommand(input, managedFrpsContainer{Name: "iquops-frps-node-server", Image: "registry.example.test/frps:v1"})
	for _, expected := range []string{"docker container run -d", "iquops.tunnelRunId=run_example", "0.0.0.0:7000:7000/tcp", "0.0.0.0:8080:8080/tcp", "/etc/frp/frps.toml"} {
		if !strings.Contains(run, expected) {
			t.Fatalf("active container command lacks %q", expected)
		}
	}
}

func TestManagedFrpsInstallWorksWithoutSwarm(t *testing.T) {
	created := false
	_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case strings.HasPrefix(command, "docker version --format "):
			return "27.1.0", 0
		case strings.HasPrefix(command, "docker container ls "):
			if created {
				return "container_example|iquops-frps-node-server", 0
			}
			return "", 0
		case strings.HasPrefix(command, "docker pull "):
			return "", 0
		case strings.HasPrefix(command, "docker container create "):
			created = true
			return "container_example", 0
		case strings.HasPrefix(command, "docker container inspect --format "):
			return `{"iquops.owner":"iquops","iquops.component":"frps","iquops.lifecycle":"persistent","iquops.serverId":"server"}` + "\ncreated\nregistry.example.test/frps:v1", 0
		default:
			t.Fatalf("FRPS installation used a command outside standalone Docker: %s", command)
			return "", 1
		}
	})
	e := NewSystemServerRuntimeExecutor()
	if err := e.InstallFrps(context.Background(), ServerRuntimeExecutionInput{Server: server, SSHKey: key}, "", "registry.example.test/frps:v1"); err != nil {
		t.Fatalf("standalone Docker install failed: %v", err)
	}
}

type testFrpsRuntimeExecutor struct{ installs, uninstalls int }

func (f *testFrpsRuntimeExecutor) InstallFrps(context.Context, ServerRuntimeExecutionInput, string, string) error {
	f.installs++
	return nil
}

func (f *testFrpsRuntimeExecutor) UninstallFrps(context.Context, ServerRuntimeExecutionInput) error {
	f.uninstalls++
	return nil
}

func TestFrpsRuntimeActionsVerifyProbeAndBlockActiveRun(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	executor := &testFrpsRuntimeExecutor{}
	runtime.FrpsRuntimeExecutor = executor
	probe := runtime.ServerRuntimeExecutor.(*fakeServerRuntimeExecutor)
	task := domain.Task{TargetID: "srv_gateway"}
	probe.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "frps": false, "frpsStatus": "missing", "frpsManagedPresent": false}}
	if _, err := runtime.executeFrpsRuntimeAction(ctx, task, true); err == nil || err.Error() != "FRPS_POST_INSTALL_PROBE_FAILED" {
		t.Fatalf("实际安装未核验时应失败：%v", err)
	}
	probe.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "frps": true, "frpsStatus": "installed", "frpsPresent": true, "frpsManagedPresent": true}}
	if _, err := runtime.executeFrpsRuntimeAction(ctx, task, true); err != nil {
		t.Fatal(err)
	}
	if err := store.MutateState(ctx, func(state *domain.State) error {
		state.FrpTunnelRuns = append(state.FrpTunnelRuns, domain.FrpTunnelRun{ID: "run_example", ServerID: "srv_gateway", Status: domain.FrpTunnelStatusRunning})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.executeFrpsRuntimeAction(ctx, task, false); err == nil || err.Error() != "FRPS_UNINSTALL_BLOCKED_ACTIVE_TUNNEL" {
		t.Fatalf("活动隧道必须阻断卸载：%v", err)
	}
	if executor.installs != 2 || executor.uninstalls != 0 {
		t.Fatal("远端调用次数错误")
	}
}

func TestFrpsIdleNoticeReflectsCurrentTunnelState(t *testing.T) {
	server := domain.Object{"id": "server_example", "health": domain.Object{"metrics": domain.Object{"frpsPresent": true}}}
	state := domain.State{Servers: []domain.Object{server}}
	if metrics := serverRuntimeMetrics(enrichServer(server, state)); metrics["frpsIdle"] != true {
		t.Fatal("无隧道但存在 FRPS 应提示卸载")
	}
	state.FrpTunnelRuns = []domain.FrpTunnelRun{{ID: "run_example", ServerID: "server_example", Status: domain.FrpTunnelStatusRunning}}
	if metrics := serverRuntimeMetrics(enrichServer(server, state)); metrics["frpsIdle"] != false || metrics["frpsInUse"] != true {
		t.Fatal("活动隧道应隐藏卸载提醒")
	}
	state.FrpTunnelRuns[0].Status = domain.FrpTunnelStatusCleanupRequired
	if metrics := serverRuntimeMetrics(enrichServer(server, state)); metrics["frpsIdle"] != true || metrics["frpsInUse"] != true {
		t.Fatal("已断开的隧道应提醒卸载，停用入口前仍阻止卸载")
	}
}
