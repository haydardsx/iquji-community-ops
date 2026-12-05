package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

// 模拟远端已生效后本地数据库不可用；重试只能重交同一份冻结批次。
type switchingRecoveryGateway struct {
	gateway.GatewayProvider
	mu            sync.Mutex
	batch         gateway.RouteBatch
	revision      string
	calls         int
	interruptOnce func()
}

func (g *switchingRecoveryGateway) Status(context.Context) (gateway.Status, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	route := g.batch.Routes[0]
	if g.revision == g.batch.ExpectedRevision {
		route.Revision = "route-old"
	}
	return gateway.Status{
		Applications: map[string]gateway.AppliedRevision{g.batch.ApplicationID: {ApplicationID: g.batch.ApplicationID, Revision: g.revision}},
		Routes:       map[string]gateway.RouteSpec{route.ID: route},
	}, nil
}

func (g *switchingRecoveryGateway) SyncRoutes(_ context.Context, batch gateway.RouteBatch) (gateway.AppliedRevision, error) {
	g.mu.Lock()
	if !reflect.DeepEqual(batch, g.batch) {
		g.mu.Unlock()
		return gateway.AppliedRevision{}, errors.New("TEST_FROZEN_BATCH_CHANGED")
	}
	g.calls++
	g.revision = batch.Revision
	interrupt := g.interruptOnce
	g.interruptOnce = nil
	g.mu.Unlock()
	if interrupt != nil {
		interrupt()
	}
	return gateway.AppliedRevision{ApplicationID: batch.ApplicationID, Revision: batch.Revision}, nil
}

type switchingRecoveryRuntime struct {
	fakeApplicationRuntimeExecutor
	inspected []ApplicationServiceInput
	applied   int
}

func (e *switchingRecoveryRuntime) Inspect(_ context.Context, input ApplicationServiceInput) (ApplicationRuntimeSnapshot, error) {
	e.inspected = append(e.inspected, input)
	return e.snapshot, nil
}
func (e *switchingRecoveryRuntime) Apply(context.Context, ApplicationServiceInput, string, bool) (ApplicationRuntimeSnapshot, error) {
	e.applied++
	return ApplicationRuntimeSnapshot{}, errors.New("TEST_SERVICE_MUTATION_FORBIDDEN")
}

// 只模拟当前路由的持锁与无旧文件回读，不执行 shell，也不允许 Docker 命令。
func switchingRecoverySSH(t *testing.T, provider gateway.GatewayProvider, route domain.Object) (domain.Object, *atomic.Int32) {
	t.Helper()
	httpServer := httptest.NewServer(gateway.Handler(provider))
	t.Cleanup(httpServer.Close)
	signer, err := ssh.ParsePrivateKey([]byte(validTestSSHPrivateKey))
	if err != nil {
		t.Fatal(err)
	}
	config := &ssh.ServerConfig{NoClientAuth: true}
	config.AddHostKey(signer)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	dir := traefikRemoteRoot + "/route-backups"
	lock := dir + "/route-" + deploymentRouteMarker(route) + ".lock"
	lockCommand := "set -eu; mkdir -p " + shellQuote(dir) + "; exec 9>" + shellQuote(lock) +
		"; i=0; until flock -n 9; do i=$((i+1)); [ \"$i\" -lt 40 ] || exit 1; sleep 1; done; printf 'locked\\n'; exec cat >/dev/null"
	gatewayLockCommand := strings.Replace(lockCommand, shellQuote(lock), shellQuote(dir+"/gateway-mutations.lock"), 1)
	file, _, _ := deploymentRoutePaths(route)
	readCommand := fmt.Sprintf("( if [ -L %s ]; then exit 1; elif [ -f %s ]; then cat %s; fi; printf '\\n__IQUOPS_OK__' ) 2>/dev/null | head -c %d", shellQuote(file), shellQuote(file), shellQuote(file), 512<<10+1)
	rejected := &atomic.Int32{}
	go func() {
		for {
			connection, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer connection.Close()
				server, channels, requests, err := ssh.NewServerConn(connection, config)
				if err != nil {
					return
				}
				defer server.Close()
				go ssh.DiscardRequests(requests)
				for channel := range channels {
					switch channel.ChannelType() {
					case "session":
						stream, requests, err := channel.Accept()
						if err != nil {
							continue
						}
						go func() {
							defer stream.Close()
							for request := range requests {
								var command struct{ Command string }
								if request.Type != "exec" || ssh.Unmarshal(request.Payload, &command) != nil || command.Command != lockCommand && command.Command != gatewayLockCommand && command.Command != readCommand {
									rejected.Add(1)
									_ = request.Reply(false, nil)
									return
								}
								_ = request.Reply(true, nil)
								if command.Command == lockCommand || command.Command == gatewayLockCommand {
									_, _ = io.WriteString(stream, "locked\n")
									_, _ = io.Copy(io.Discard, stream)
								} else {
									_, _ = io.WriteString(stream, "\n__IQUOPS_OK__")
								}
								_, _ = stream.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{}))
								return
							}
						}()
					case "direct-streamlocal@openssh.com":
						var request struct {
							SocketPath string
							Reserved   string
							Port       uint32
						}
						if ssh.Unmarshal(channel.ExtraData(), &request) != nil || request.SocketPath != "/run/example-switching.sock" {
							rejected.Add(1)
							_ = channel.Reject(ssh.Prohibited, "仅允许当前网关")
							continue
						}
						upstream, err := net.Dial("tcp", strings.TrimPrefix(httpServer.URL, "http://"))
						if err != nil {
							_ = channel.Reject(ssh.ConnectionFailed, "网关不可用")
							continue
						}
						stream, requests, err := channel.Accept()
						if err != nil {
							_ = upstream.Close()
							continue
						}
						go ssh.DiscardRequests(requests)
						go func() { _, _ = io.Copy(upstream, stream); _ = upstream.Close() }()
						go func() { _, _ = io.Copy(stream, upstream); _ = stream.Close() }()
					default:
						rejected.Add(1)
						_ = channel.Reject(ssh.Prohibited, "未批准的测试能力")
					}
				}
			}()
		}
	}()
	return domain.Object{"publicHost": "127.0.0.1", "port": listener.Addr().(*net.TCPAddr).Port, "tinyslbSocket": "/run/example-switching.sock"}, rejected
}

func TestGenerationWorkerRecoversRemoteCutoverBeforeLocalCommit(t *testing.T) {
	r, original, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	planID := stringValue(original.Payload["releasePlanId"])
	const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	route := domain.Object{"id": "route_switching", "applicationId": "app_demo", "lastApplied": domain.Object{"revision": "route-old", "provider": "single_node", "gatewayServerId": "server_demo"}}
	batch := gateway.RouteBatch{
		ApplicationID: "app_demo", Revision: planID, ExpectedRevision: "generation-old",
		Routes: []gateway.RouteSpec{{ID: "route_switching", ApplicationID: "app_demo", Revision: "route-new", Domains: []gateway.Domain{{Name: "app.example.invalid"}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}}, Targets: []gateway.BackendTarget{{ID: "new-task", SlotKey: "one", Generation: planID, Address: "192.0.2.21", Port: 3000, Weight: 7, State: "ready"}}}},
	}
	provider := &switchingRecoveryGateway{batch: batch, revision: batch.ExpectedRevision}
	remote, rejected := switchingRecoverySSH(t, provider, route)
	newServices := []domain.Object{{"slotKey": "one", "serviceName": "demo-one-g-new", "logicalServiceName": "demo-one", "serverId": "server_demo", "replicas": 1}}
	oldServices := []domain.Object{{"slotKey": "one", "serviceName": "demo-one-g-old", "serverId": "server_demo", "replicas": 1}}
	snapshots := map[string]domain.Object{"route_switching": {"revision": "route-new", "provider": "single_node", "gatewayServerId": "server_demo", "generation": planID, "services": newServices}}
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		for key, value := range remote {
			findObject(st.Servers, "server_demo")[key] = value
		}
		domain.NormalizeServerConnections(st.Servers)
		plan := findObject(st.ReleasePlans, planID)
		plan["gatewayServerId"] = "server_demo"
		build := objectMapFromAny(plan["buildSnapshot"])
		build["sourceSnapshot"] = domain.Object{"provider": "image", "image": "example.invalid/app@" + digest}
		objectMapFromAny(build["swarmRuntime"])["services"] = newServices
		plan["generation"] = domain.Object{"id": planID, "phase": "switching", "services": newServices, "previousServices": oldServices}
		plan["artifacts"] = []domain.Object{{"serviceSlotKey": "one", "serverId": "server_demo", "imageDigest": digest}}
		findObject(st.Applications, "app_demo")["deploymentGenerations"] = domain.Object{
			"current": domain.Object{"id": "generation-old", "phase": "active", "services": oldServices},
			"pending": domain.Object{"id": planID, "phase": "switching", "services": newServices},
		}
		st.Routes = []domain.Object{route}
		for i := range st.Tasks {
			if st.Tasks[i].ID == original.ID {
				st.Tasks[i].Action = string(domain.TaskActionDeployApplication)
				st.Tasks[i].QueueResources = domain.CurrentTaskResources(*st, st.Tasks[i])
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(batch)
	var frozen domain.Object
	if err := json.Unmarshal(raw, &frozen); err != nil {
		t.Fatal(err)
	}
	if err := r.freezeGenerationRoutes(ctx, findObject(state.ReleasePlans, planID), frozen, snapshots); err != nil {
		t.Fatal(err)
	}
	closed := make(chan error, 1)
	provider.interruptOnce = func() { closed <- r.Store.Close() }
	// 首次 Worker 已收到切流成功，但数据库关闭阻止 current 与任务终态落库。
	_, interruptedErr := r.RunWorkerOnce(ctx)
	if interruptedErr == nil {
		t.Fatal("故障注入未阻断本地落库")
	}
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	default:
		t.Fatal("Worker 在远端切流之前失败，未触发中断窗口", interruptedErr)
	}
	store, err := sqlite.Open(ctx, r.Config.DatabasePath, r.Config.RepositoryRoot)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	interrupted, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	generations := objectMapFromAny(findObject(interrupted.Applications, "app_demo")["deploymentGenerations"])
	if objectMapFromAny(generations["current"])["id"] != "generation-old" || objectMapFromAny(generations["pending"])["phase"] != "switching" || objectMapFromAny(findObject(interrupted.Routes, "route_switching")["lastApplied"])["revision"] != "route-old" {
		t.Fatal("未保留远端切流后、本地记账前的中断窗口")
	}
	if task := findTask(interrupted.Tasks, original.ID); task == nil || task.Status != "executing" || task.Attempt != 1 {
		t.Fatal("原发布任务没有保留待接管的执行租约", task)
	}
	// 恢复不得采用后来编辑的路由或逻辑服务草稿。
	if err := store.MutateState(ctx, func(st *domain.State) error {
		findObject(st.Routes, "route_switching")["domains"] = []domain.Object{{"name": "changed.example.invalid"}}
		config := findObjectBy(st.ApplicationDeploymentConfigs, "applicationId", "app_demo")
		objectMapFromAny(config["swarmRuntime"])["services"] = []domain.Object{{"slotKey": "one", "serviceName": "unapproved-draft", "serverId": "server_demo", "replicas": 1}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	restarted := NewRuntime(r.Config, store)
	executor := &switchingRecoveryRuntime{fakeApplicationRuntimeExecutor: fakeApplicationRuntimeExecutor{snapshot: ApplicationRuntimeSnapshot{Availability: "available", Status: "running", CheckedAt: domain.Now(), Services: []ApplicationServiceState{{ServiceSlotKey: "one", ServiceName: "demo-one-g-new", ServerID: "server_demo", DesiredReplicas: 1, RunningReplicas: 1}}}}}
	restarted.ApplicationRuntimeExecutor = executor
	if err := store.ExpirePreviousWorkerLeases(ctx); err != nil {
		t.Fatal(err)
	}
	if result, err := restarted.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
		t.Fatal("新 Worker 未接管原发布任务", result, err)
	}
	state, err = store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if task := findTask(state.Tasks, original.ID); task == nil || task.Status != "succeeded" || task.Attempt != 2 {
		t.Fatal("原发布任务未保持身份并成功恢复", task)
	}
	plan := findObject(state.ReleasePlans, planID)
	generations = objectMapFromAny(findObject(state.Applications, "app_demo")["deploymentGenerations"])
	current, previous := objectMapFromAny(generations["current"]), objectMapFromAny(generations["previous"])
	if current["id"] != planID || previous["id"] != "generation-old" || previous["cleanupRequired"] != true || len(objectMapFromAny(generations["pending"])) != 0 || objectSlice(previous["services"])[0]["serviceName"] != "demo-one-g-old" {
		t.Fatal("恢复没有完成代际记账或遗失保留旧代", generations)
	}
	if plan["status"] != "succeeded" || plan["imageDigest"] != digest || objectMapFromAny(plan["generation"])["phase"] != "switched" || objectMapFromAny(findObject(state.Routes, "route_switching")["lastApplied"])["generation"] != planID {
		t.Fatal("恢复遗失发布制品或冻结路由快照")
	}
	provider.mu.Lock()
	calls, revision := provider.calls, provider.revision
	provider.mu.Unlock()
	if calls != 2 || revision != planID || rejected.Load() != 0 || executor.applied != 0 || len(executor.inspected) != 1 || executor.inspected[0].Services[0].ServiceName != "demo-one-g-new" {
		t.Fatal("恢复重建服务、改变冻结目标或没有幂等重交原批次", calls, revision, rejected.Load(), executor.applied, executor.inspected)
	}
}
