package application

import (
	"context"
	"io"
	"net"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/adapter/sqlite"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

type recoveryGateway struct {
	gateway.GatewayProvider
	route gateway.RouteSpec
	reads atomic.Int32
}

func (g *recoveryGateway) Status(context.Context) (gateway.Status, error) {
	return gateway.Status{Routes: map[string]gateway.RouteSpec{"route": g.route}}, nil
}

func (g *recoveryGateway) SyncRoute(_ context.Context, route gateway.RouteSpec) (gateway.AppliedRevision, error) {
	g.reads.Add(1)
	return gateway.AppliedRevision{ApplicationID: route.ApplicationID, Revision: route.Revision}, nil
}

// 测试只转发指定网关 RPC 并持有网关互斥锁，拒绝其他宿主能力。
func recoveryGatewaySSH(t *testing.T, provider gateway.GatewayProvider) domain.Object {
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
					if channel.ChannelType() == "session" {
						stream, requests, err := channel.Accept()
						if err != nil {
							continue
						}
						go func() {
							defer stream.Close()
							for request := range requests {
								var command struct{ Command string }
								dir := traefikRemoteRoot + "/route-backups"
								want := "set -eu; mkdir -p " + shellQuote(dir) + "; exec 9>" + shellQuote(dir+"/gateway-mutations.lock") + "; i=0; until flock -n 9; do i=$((i+1)); [ \"$i\" -lt 40 ] || exit 1; sleep 1; done; printf 'locked\\n'; exec cat >/dev/null"
								if request.Type != "exec" || ssh.Unmarshal(request.Payload, &command) != nil || command.Command != want {
									_ = request.Reply(false, nil)
									return
								}
								_ = request.Reply(true, nil)
								_, _ = io.WriteString(stream, "locked\n")
								_, _ = io.Copy(io.Discard, stream)
								_, _ = stream.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{}))
								return
							}
						}()
						continue
					}
					var request struct {
						SocketPath string
						Reserved   string
						Port       uint32
					}
					if channel.ChannelType() != "direct-streamlocal@openssh.com" || ssh.Unmarshal(channel.ExtraData(), &request) != nil || request.SocketPath != "/run/example-gateway.sock" {
						_ = channel.Reject(ssh.Prohibited, "仅允许网关回读")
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
				}
			}()
		}
	}()
	return domain.Object{"publicHost": "127.0.0.1", "port": listener.Addr().(*net.TCPAddr).Port, "tinyslbSocket": "/run/example-gateway.sock"}
}

func TestGenerationRecoveryAfterStoreReopenAndWorkerLeaseExpiry(t *testing.T) {
	r, originalTask, _ := seededJenkinsExecution(t)
	ctx := context.Background()
	planID := stringValue(originalTask.Payload["releasePlanId"])
	provider := &recoveryGateway{route: gateway.RouteSpec{ID: "route_recovery", ApplicationID: "app_demo", Revision: "route-new"}}
	remote := recoveryGatewaySSH(t, provider)
	const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		for key, value := range remote {
			findObject(st.Servers, "server_demo")[key] = value
		}
		domain.NormalizeServerConnections(st.Servers)
		plan := findObject(st.ReleasePlans, planID)
		plan["gatewayServerId"], plan["status"] = "server_demo", "failed"
		build := objectMapFromAny(plan["buildSnapshot"])
		build["sourceSnapshot"] = domain.Object{"provider": "image", "image": "example.invalid/app@" + digest}
		services := objectSlice(objectMapFromAny(build["swarmRuntime"])["services"])
		plan["generation"] = domain.Object{"phase": "switched", "services": services}
		plan["artifacts"] = []domain.Object{{"serviceSlotKey": "one", "serverId": "server_demo", "imageDigest": digest}}
		findObject(st.Applications, "app_demo")["deploymentGenerations"] = domain.Object{
			"current":  domain.Object{"id": planID, "phase": "active", "services": services},
			"previous": domain.Object{"id": "retained", "phase": "retained", "services": []domain.Object{{"serviceName": "old-service"}}},
		}
		st.Routes = []domain.Object{{"id": "route_recovery", "applicationId": "app_demo", "lastApplied": domain.Object{"revision": "route-new"}}}
		for i := range st.Tasks {
			st.Tasks[i].Status = "failed"
		}
		for i := range st.OperationRuns {
			st.OperationRuns[i].Status = "failed"
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	task, err := r.CreateGenerationRecovery(ctx, "app_demo", planID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ConfirmTask(ctx, task.ID); err != nil {
		t.Fatal(err)
	}
	claimed, err := r.Store.ClaimNextTask(ctx, time.Minute)
	if err != nil || claimed == nil || claimed.ID != task.ID {
		t.Fatal("无法模拟已领取后中断", err)
	}
	if _, err := r.CreateGenerationRecovery(ctx, "app_demo", planID); err == nil || err.Error() != "APPLICATION_GENERATION_OPERATION_ACTIVE" {
		t.Fatal("正在执行恢复时仍可创建重复恢复", err)
	}
	if err := r.Store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := sqlite.Open(ctx, r.Config.DatabasePath, r.Config.RepositoryRoot)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	restarted := NewRuntime(r.Config, store)
	restarted.ApplicationRuntimeExecutor = &fakeApplicationRuntimeExecutor{snapshot: ApplicationRuntimeSnapshot{Availability: "available", Status: "running", CheckedAt: domain.Now()}}
	if err := store.ExpirePreviousWorkerLeases(ctx); err != nil {
		t.Fatal(err)
	}
	if result, err := restarted.RunWorkerOnce(ctx); err != nil || result.Processed != 1 {
		t.Fatal("新 Worker 未接管原操作", result, err)
	}
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, got := range state.Tasks {
		if got.ID == task.ID && (got.Status != "succeeded" || got.Attempt != 2) {
			t.Fatal("原恢复任务未保留身份并完成", got.Status, got.Attempt)
		}
	}
	plan := findObject(state.ReleasePlans, planID)
	previous := objectMapFromAny(objectMapFromAny(findObject(state.Applications, "app_demo")["deploymentGenerations"])["previous"])
	if plan["status"] != "succeeded" || plan["imageDigest"] != digest || previous["id"] != "retained" || provider.reads.Load() != 1 {
		t.Fatal("恢复遗失发布事实、删除旧代或遗漏网关回读")
	}
}
