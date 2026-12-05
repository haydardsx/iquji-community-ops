package application

import (
	"context"
	"encoding/json"
	"io"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/platform"
)

func TestTinySLBLifecycleVerifiesRemoteRoutesBeforeMutation(t *testing.T) {
	emptyDynamic := `{"http":{"routers":{"iquops-acme":{},"iquops-snapshot":{}}}}`
	emptyState, busyState := `{"routes":{}}`, `{"routes":{"app/route":{}}}`
	cases := []struct {
		name, status, offline, want string
		stopped, missing, rpcFail   bool
	}{
		{name: "活动路由", status: busyState, want: "PLUGIN_INSTANCE_IN_USE"},
		{name: "空路由", status: emptyState},
		{name: "缺失路由字段", status: `{}`, want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "空值路由字段", status: `{"routes":null}`, want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "路由类型错误", status: `{"routes":[]}`, want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "配置回退未核验", status: `{"routes":{},"lastError":"GATEWAY_ROLLBACK_FAILED"}`, want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "状态查询失败", rpcFail: true, want: "PLUGIN_RPC_UNAVAILABLE"},
		{name: "停止后空快照", stopped: true, offline: emptyState + "\nnull\n" + emptyDynamic},
		{name: "从未写入快照", stopped: true, offline: "null\nnull\n" + emptyDynamic},
		{name: "停止后残留路由", stopped: true, offline: busyState + "\nnull\n" + emptyDynamic, want: "PLUGIN_INSTANCE_IN_USE"},
		{name: "停止后未完成事务", stopped: true, offline: emptyState + "\n" + busyState + "\n" + emptyDynamic, want: "PLUGIN_INSTANCE_IN_USE"},
		{name: "停止后残留转发", stopped: true, offline: emptyState + "\nnull\n" + `{"http":{"routers":{"iquops-acme":{},"iquops-snapshot":{},"business":{}}}}`, want: "PLUGIN_INSTANCE_IN_USE"},
		{name: "停止后无可核验配置", stopped: true, offline: "null\nnull\nnull", want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "停止后损坏快照", stopped: true, offline: "{broken", want: "PLUGIN_GATEWAY_STATE_UNVERIFIED"},
		{name: "服务已删重试", missing: true, offline: emptyState + "\nnull\n" + emptyDynamic},
		{name: "服务消失但路由仍在", missing: true, offline: busyState + "\nnull\n" + emptyDynamic, want: "PLUGIN_INSTANCE_IN_USE"},
	}
	for _, action := range []string{"stop_plugin", "uninstall_plugin"} {
		for _, tc := range cases {
			if tc.missing && action == "stop_plugin" {
				continue
			}
			t.Run(action+"/"+tc.name, func(t *testing.T) {
				instance := domain.Object{"id": "plugin-gateway", "serverId": "gateway", "pluginId": "iquops-tinyslb", "status": "running"}
				manifest, err := pluginManifest(pluginPackage(domain.State{}, "iquops-tinyslb@1.0.0"))
				if err != nil {
					t.Fatal(err)
				}
				var mu sync.Mutex
				var calls []string
				_, server, key := runtimeProbeSSHWithInput(t, func(command string, input io.Reader) (string, uint32) {
					mu.Lock()
					defer mu.Unlock()
					switch {
					case strings.HasPrefix(command, "docker service ls"):
						if tc.missing {
							return "", 0
						}
						return pluginServiceName(instance), 0
					case strings.Contains(command, "{{json .Spec.Labels}}"):
						return `{"iquops.owner":"iquops","iquops.plugin-instance":"plugin-gateway","iquops.plugin-id":"iquops-tinyslb"}`, 0
					case strings.Contains(command, "{{.Spec.Mode.Replicated.Replicas}}"):
						if tc.stopped {
							return "0", 0
						}
						return "1", 0
					case strings.HasPrefix(command, "curl "):
						var request struct{ ID, Method string }
						if err := json.NewDecoder(input).Decode(&request); err != nil {
							return "", 1
						}
						calls = append(calls, request.Method)
						result := `{}`
						if request.Method == "gateway.status" {
							if tc.rpcFail {
								return "", 1
							}
							result = tc.status
						}
						out, _ := json.Marshal(domain.Object{"jsonrpc": "2.0", "id": request.ID, "result": json.RawMessage(result)})
						return string(out), 0
					case strings.HasPrefix(command, "set -e\nfor iquops_guard_file"):
						calls = append(calls, "offline.status")
						for _, file := range []string{pluginRemoteRoot(instance) + "/data/state.json", pluginRemoteRoot(instance) + "/data/pending.json", traefikRemoteRoot + "/dynamic/iquops-tinyslb.yml"} {
							if !strings.Contains(command, shellQuote(file)) {
								return "", 1
							}
						}
						return tc.offline, 0
					case strings.HasPrefix(command, "docker service rm "):
						calls = append(calls, "remove")
						return "", 0
					case strings.HasPrefix(command, "docker service scale "):
						calls = append(calls, "scale")
						return "", 0
					default:
						return "", 1
					}
				})
				executor := NewBuiltinPluginExecutor(platform.Config{})
				_, err = executor.Execute(context.Background(), PluginExecutionInput{OperationID: "operation", Instance: instance, Manifest: manifest, Server: server, SSHKey: key, Action: action})
				if tc.want == "" && err != nil || tc.want != "" && (err == nil || err.Error() != tc.want) {
					t.Fatalf("得到 %v，预期 %q", err, tc.want)
				}
				mu.Lock()
				defer mu.Unlock()
				if tc.want != "" {
					if slices.Contains(calls, "remove") || slices.Contains(calls, "scale") || slices.Contains(calls, "plugin.stop") {
						t.Fatalf("核验失败仍修改远端: %v", calls)
					}
				} else {
					want := "gateway.status"
					if tc.stopped || tc.missing {
						want = "offline.status"
					}
					if len(calls) == 0 || calls[0] != want {
						t.Fatalf("远端核验没有先于修改: %v", calls)
					}
					if action == "uninstall_plugin" && !tc.missing && !slices.Contains(calls, "remove") || action == "stop_plugin" && !tc.stopped && !slices.Contains(calls, "scale") {
						t.Fatalf("空闲实例未完成操作: %v", calls)
					}
				}
			})
		}
	}
}
