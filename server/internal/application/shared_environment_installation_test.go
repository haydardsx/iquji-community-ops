package application

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func environmentSourceForTest(t *testing.T, ctx context.Context, r *Runtime, index int) domain.Object {
	t.Helper()
	result, err := r.ServerSharedEnvironment(ctx, "srv_gateway")
	if err != nil {
		t.Fatal(err)
	}
	raw, exists := objectSlice(result["resources"])[index]["installationSource"]
	if !exists {
		return nil
	}
	source := objectMapFromAny(raw)
	if source["kind"] == nil || !observedAfter(stringValue(source["installedAt"]), "") {
		t.Fatal("安装来源缺少类型或时间", source)
	}
	return source
}

func TestSharedEnvironmentDockerInstallationSource(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	ready := domain.Object{"ssh": true, "docker": true}
	result := domain.Object{"metrics": ready}
	executor := &fakeServerRuntimeExecutor{installDockerResult: result}
	r.ServerRuntimeExecutor = executor
	task := domain.Task{Action: "install_docker_engine", TargetKind: "server", TargetID: "srv_gateway"}
	source := func() domain.Object { return environmentSourceForTest(t, ctx, r, 0) }
	if _, err := r.executeInstallDockerEngine(ctx, task); err != nil || source() != nil {
		t.Fatal("既有引擎被错误认作新装", err)
	}
	result["dockerNewInstallation"] = true
	executor.installDockerErr = errors.New("REMOTE_DOCKER_INSTALL_FAILED")
	if _, err := r.executeInstallDockerEngine(ctx, task); err == nil || source() != nil {
		t.Fatal("安装失败仍记录了来源")
	}
	executor.installDockerErr = nil
	if _, err := r.executeInstallDockerEngine(ctx, task); err != nil {
		t.Fatal(err)
	}
	first := source()
	if first["kind"] != "ops" || len(first) != 2 {
		t.Fatal("缺少首次安装来源", first)
	}
	result["dockerNewInstallation"] = false
	if _, err := r.executeInstallDockerEngine(ctx, task); err != nil || !reflect.DeepEqual(first, source()) {
		t.Fatal("重复执行更改首次来源", err)
	}
	if err := r.applyServerRuntimeProbe(ctx, task.TargetID, domain.Object{"metrics": domain.Object{"ssh": false, "docker": false}}); err != nil || !reflect.DeepEqual(first, source()) {
		t.Fatal("失联清除了首次来源", err)
	}
	if _, err := r.UpdateObject(ctx, "servers", task.TargetID, domain.Object{"sharedEnvironment": nil}); err != nil || !reflect.DeepEqual(first, source()) {
		t.Fatal("普通编辑清除了首次来源", err)
	}
	executor.uninstallDockerResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": false, "dockerStatus": "missing"}}
	if _, err := r.executeUninstallDockerEngine(ctx, task); err != nil {
		t.Fatal(err)
	}
	if err := r.applyServerRuntimeProbe(ctx, task.TargetID, result); err != nil || source() != nil {
		t.Fatal("卸载后再次发现引擎沿用了旧来源", err)
	}
}

func TestSharedEnvironmentSwarmInstallationSource(t *testing.T) {
	for role, kind := range map[string]string{"manager": "swarm-init", "worker": "swarm-join"} {
		t.Run(role, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			if err := store.MutateState(ctx, func(s *domain.State) error {
				s.Servers = append(s.Servers, domain.Object{"id": "manager", "secretAssetIds": []string{"asset_deploy"}})
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			task := domain.Task{Action: "install_docker_swarm", TargetKind: "server", TargetID: "srv_gateway", Payload: domain.Object{"mode": role, "managerServerId": "manager"}}
			metrics := domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": role, "swarmVerificationStatus": "verified", "swarmClusterId": "cluster", "swarmNodeId": "node"}
			result := domain.Object{"metrics": cloneObject(metrics)}
			probe := domain.Object{"metrics": metrics}
			executor := &fakeServerRuntimeExecutor{
				installSwarm: func(context.Context, ServerRuntimeExecutionInput) (domain.Object, error) { return result, nil },
				probeResult:  probe,
			}
			r.ServerRuntimeExecutor = executor
			source := func() domain.Object { return environmentSourceForTest(t, ctx, r, 1) }
			if _, err := r.executeInstallDockerSwarm(ctx, task); err != nil || source() != nil {
				t.Fatal("已有成员被标记为本次新建", err)
			}
			result["swarmNewMembership"] = true
			metrics["swarmVerificationStatus"] = "stale"
			if _, err := r.executeInstallDockerSwarm(ctx, task); err == nil || source() != nil {
				t.Fatal("身份未核验便写入了来源")
			}
			metrics["swarmVerificationStatus"], metrics["swarmNodeId"] = "verified", "other"
			if _, err := r.executeInstallDockerSwarm(ctx, task); err != nil || source() != nil {
				t.Fatal("复核身份不一致仍写入了来源", err)
			}
			metrics["swarmNodeId"] = "node"
			if _, err := r.executeInstallDockerSwarm(ctx, task); err != nil {
				t.Fatal(err)
			}
			first := source()
			if first["kind"] != kind || len(first) != 2 {
				t.Fatal("来源未区分新建和加入，或泄露内部身份", first)
			}
			result["swarmNewMembership"] = false
			if _, err := r.executeInstallDockerSwarm(ctx, task); err != nil || !reflect.DeepEqual(source(), first) {
				t.Fatal("已有成员复核改变了来源", err)
			}
			metrics["swarmClusterId"] = "other"
			if err := r.applyServerRuntimeProbe(ctx, task.TargetID, probe); err != nil || source() != nil {
				t.Fatal("集群身份改变仍沿用原来源", err)
			}
			metrics["swarmClusterId"] = "cluster"
			if err := r.applyServerRuntimeProbe(ctx, task.TargetID, probe); err != nil || source() != nil {
				t.Fatal("切换集群后旧来源重新出现", err)
			}
		})
	}
}

func TestSharedEnvironmentInstallationFollowsSwarmRebuildAndRemoval(t *testing.T) {
	r, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	previous := domain.Object{"kind": "swarm-join", "installedAt": "2025-01-01T00:00:00Z", "swarmClusterId": "old", "swarmNodeId": "old-node"}
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Servers[0]["sharedEnvironment"] = domain.Object{"swarm": previous}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	active := domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmClusterId": "new", "swarmNodeId": "new-node", "swarmVerificationStatus": "verified"}}
	executor := &fakeServerRuntimeExecutor{
		probeResult:    active,
		rebuildSwarm:   func(context.Context, ServerRuntimeExecutionInput) (domain.Object, error) { return active, nil },
		uninstallSwarm: func(context.Context, ServerRuntimeExecutionInput) (domain.Object, error) { return nil, nil },
	}
	r.ServerRuntimeExecutor = executor
	task, err := r.CreateSwarmRebuildOperation(ctx, "srv_gateway", "public", "192.0.2.10")
	if err != nil {
		t.Fatal(err)
	}
	confirmAndRunTaskForTest(t, r, ctx, task.ID)
	source := func() domain.Object { return environmentSourceForTest(t, ctx, r, 1) }
	if got := source(); got["kind"] != "swarm-init" || got["installedAt"] == previous["installedAt"] {
		t.Fatal("重建后没有记录新集群来源", got)
	}
	executor.probeResult = domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": false, "swarmVerificationStatus": "not_joined", "swarmStatus": "inactive"}}
	task, err = r.CreateTask(ctx, "uninstall_docker_swarm", "server", "srv_gateway", "示例节点", nil)
	if err != nil {
		t.Fatal(err)
	}
	confirmAndRunTaskForTest(t, r, ctx, task.ID)
	state, err := store.LoadState(ctx)
	if err != nil || findTask(state.Tasks, task.ID).Status != "succeeded" || objectMapFromAny(state.Servers[0]["sharedEnvironment"])["swarm"] != nil {
		t.Fatal("离群未清除记录", err)
	}
	if err := r.applyServerRuntimeProbe(ctx, task.TargetID, active); err != nil || source() != nil {
		t.Fatal("再次发现集群沿用了此前已离群的记录", err)
	}
}

func TestSharedEnvironmentInstallationMonitoringInvalidatesPastIdentity(t *testing.T) {
	active := domain.Object{"swarm": true, "swarmVerificationStatus": "verified", "swarmClusterId": "cluster", "swarmNodeId": "node"}
	for _, test := range []struct {
		name   string
		sample domain.Object
		keep   bool
	}{
		{"失联", domain.Object{"swarm": false}, true},
		{"离群", domain.Object{"swarm": false, "swarmVerificationStatus": "not_joined"}, false},
		{"换集群", domain.Object{"swarm": true, "swarmVerificationStatus": "verified", "swarmNodeId": "node", "swarmClusterId": "new"}, false},
		{"换节点", domain.Object{"swarm": true, "swarmVerificationStatus": "verified", "swarmNodeId": "new", "swarmClusterId": "cluster"}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			source := domain.Object{"kind": "swarm-join", "installedAt": "2025-01-01T00:00:00Z", "swarmClusterId": "cluster", "swarmNodeId": "node"}
			server := domain.Object{"id": "one", "sharedEnvironment": domain.Object{"swarm": source}}
			state := domain.State{Servers: []domain.Object{server}}
			applyMonitoringSwarmMetrics(&state, "one", active, "2025-01-01T00:00:02Z")
			applyMonitoringSwarmMetrics(&state, "one", domain.Object{"swarmVerificationStatus": "not_joined"}, "2025-01-01T00:00:01Z")
			if environmentInstallationSource(server, "swarm") == nil {
				t.Fatal("过时离群采样清除了有效来源")
			}
			applyMonitoringSwarmMetrics(&state, "one", test.sample, "2025-01-01T00:00:03Z")
			applyMonitoringSwarmMetrics(&state, "one", active, "2025-01-01T00:00:04Z")
			if got := environmentInstallationSource(server, "swarm"); (got != nil) != test.keep {
				t.Fatal("原身份再次出现时使用了错误的安装来源", got)
			}
		})
	}
}

func TestSharedEnvironmentInstallationLateSwarmVerification(t *testing.T) {
	for _, test := range []struct {
		name, node, verification  string
		fullProbe, departed, want bool
	}{
		{"周期采样先完成", "node", "verified", false, false, true},
		{"主动探测先完成", "node", "verified", true, false, true},
		{"较新节点", "other", "verified", false, false, false},
		{"新身份未核验", "node", "stale", false, false, false},
		{"离群后恢复同一身份", "node", "verified", false, true, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			const latest = "2025-01-01T00:00:03Z"
			if err := store.MutateState(ctx, func(s *domain.State) error {
				if test.departed {
					applyMonitoringSwarmMetrics(s, "srv_gateway", domain.Object{"swarmVerificationStatus": "not_joined"}, "2025-01-01T00:00:02Z")
				}
				applyMonitoringSwarmMetrics(s, "srv_gateway", domain.Object{"swarm": true, "swarmVerificationStatus": test.verification, "swarmClusterId": "cluster", "swarmNodeId": test.node, "swarmRole": "manager", "swarmNetwork": "latest"}, latest)
				if test.fullProbe {
					objectMapFromAny(s.Servers[0]["health"])["checkedAt"] = latest
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			probe := domain.Object{"checkedAt": "2025-01-01T00:00:01Z", "metrics": domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmVerificationStatus": "verified", "swarmClusterId": "cluster", "swarmNodeId": "node", "swarmNetwork": "old"}}
			r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{probeResult: probe}
			if err := r.refreshInstalledSwarm(ctx, ServerRuntimeExecutionInput{Server: domain.Object{"id": "srv_gateway"}, SwarmMode: "manager"}, probe); err != nil {
				t.Fatal(err)
			}
			state, err := store.LoadState(ctx)
			if err != nil {
				t.Fatal(err)
			}
			current := serverRuntimeMetrics(state.Servers[0])
			if current["swarmCheckedAt"] != latest || current["swarmNetwork"] != "latest" || current["swarmNodeId"] != test.node || current["swarmVerificationStatus"] != test.verification {
				t.Fatal("迟到复核回退了新的节点事实", current)
			}
			if source := environmentSourceForTest(t, ctx, r, 1); (source != nil) != test.want {
				t.Fatal("迟到复核没有按当前核验身份记录来源", source)
			}
		})
	}
}

func TestSharedEnvironmentInstallationVerifiedRebuildResume(t *testing.T) {
	for _, test := range []struct {
		name, node string
		want       bool
	}{
		{"重建核验后中断", "node", true},
		{"检查点与当前节点不同", "other", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			r, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			task, err := r.CreateSwarmRebuildOperation(ctx, "srv_gateway", "public", "192.0.2.10")
			if err != nil {
				t.Fatal(err)
			}
			if _, err = r.ConfirmTask(ctx, task.ID); err != nil {
				t.Fatal(err)
			}
			if err = store.MutateState(ctx, func(s *domain.State) error {
				cp := rebuildTaskCheckpoint(task.ID, "verified")
				cp["newClusterId"], cp["newNodeId"] = "cluster", test.node
				findTask(s.Tasks, task.ID).Payload["swarmRebuildCheckpoint"] = cp
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			result := domain.Object{"metrics": domain.Object{"ssh": true, "docker": true, "swarm": true, "swarmRole": "manager", "swarmClusterId": "cluster", "swarmNodeId": "node", "swarmVerificationStatus": "verified"}}
			r.ServerRuntimeExecutor = &fakeServerRuntimeExecutor{
				probeResult: result,
				rebuildSwarm: func(_ context.Context, input ServerRuntimeExecutionInput) (domain.Object, error) {
					if !input.SwarmRebuildRestoreOnly {
						t.Fatal("没有按原检查点继续核验")
					}
					return result, nil
				},
			}
			if _, err = r.RunWorkerOnce(ctx); err != nil {
				t.Fatal(err)
			}
			if got := environmentSourceForTest(t, ctx, r, 1); (got["kind"] == "swarm-init") != test.want {
				t.Fatal("中断续跑没有按已核验的集群身份记录来源", got)
			}
		})
	}
}

func TestSharedEnvironmentInstallationDockerRemovalVerificationTime(t *testing.T) {
	during := make(chan string, 1)
	_, server, key := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch command {
		case dockerRemovalReadinessScript():
			return "", 0
		case dockerUninstallScript():
			during <- domain.Now()
			return "removed", 0
		case dockerPresenceCommand:
			return "missing", 0
		default:
			return "", 1
		}
	})
	result, err := NewSystemServerRuntimeExecutor().UninstallDockerEngine(context.Background(), ServerRuntimeExecutionInput{Server: server, SSHKey: key})
	if err != nil {
		t.Fatal(err)
	}
	if !observedAfter(stringValue(result["checkedAt"]), <-during) {
		t.Fatal("卸载完成的缺失核验时间早于卸载过程中的观测")
	}
}
