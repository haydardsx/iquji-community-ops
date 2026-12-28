package application

import (
	"errors"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestTinySLBRemovalProtectsBusinessReferences(t *testing.T) {
	instance := domain.Object{"id": "plugin-gateway", "serverId": "gateway", "pluginId": "iquops-tinyslb"}
	binding := domain.Object{"runtimeKind": "swarm", "gatewayServerId": "gateway"}
	domainMapping := []domain.FrpTunnelMapping{{PublicDomain: "app.example.test"}}
	cases := []struct {
		name  string
		state domain.State
	}{
		{"入口资产", domain.State{Ingresses: []domain.Object{{"serverIds": []string{"gateway"}}}}},
		{"网关入口", domain.State{GatewayRoutes: []domain.GatewayRoute{{ServerID: "gateway"}}}},
		{"Jenkins 已生效入口", domain.State{Servers: []domain.Object{{"jenkinsAccess": domain.Object{"applied": binding}}}}},
		{"Jenkins 待同步入口", domain.State{Servers: []domain.Object{{"jenkinsAccess": domain.Object{"pending": binding}}}}},
		{"Jenkins 待回收入口", domain.State{Servers: []domain.Object{{"jenkinsAccess": domain.Object{"retiring": binding}}}}},
		{"域名跳转声明", domain.State{Domains: []domain.Object{{"redirect": binding}}}},
		{"域名跳转已生效", domain.State{Domains: []domain.Object{{"redirectRuntime": domain.Object{"lastApplied": binding}}}}},
		{"域名跳转待同步", domain.State{Domains: []domain.Object{{"redirectRuntime": domain.Object{"pendingRemote": binding}}}}},
		{"FRP 域名映射声明", domain.State{FrpTunnels: []domain.FrpTunnel{{ServerID: "gateway", Mappings: domainMapping}}}},
		{"FRP 域名映射运行", domain.State{FrpTunnelRuns: []domain.FrpTunnelRun{{ServerID: "gateway", Status: domain.FrpTunnelStatusRunning, Mappings: domainMapping}}}},
		{"FRP 待清理映射", domain.State{FrpTunnelRuns: []domain.FrpTunnelRun{{ServerID: "gateway", Status: domain.FrpTunnelStatusCleanupRequired, Mappings: domainMapping}}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := pluginRemovalGuard(tc.state, instance); err == nil || err.Error() != "PLUGIN_INSTANCE_IN_USE" {
				t.Fatalf("未保护业务引用: %v", err)
			}
			other := cloneObject(instance)
			other["serverId"] = "another-gateway"
			if err := pluginRemovalGuard(tc.state, other); err != nil {
				t.Fatalf("错误阻断无关网关: %v", err)
			}
		})
	}
	state := domain.State{
		FrpTunnels:                   []domain.FrpTunnel{{ServerID: "gateway", Mappings: []domain.FrpTunnelMapping{{FrpsProxyPort: 9000}}}},
		FrpTunnelRuns:                []domain.FrpTunnelRun{{ServerID: "gateway", Status: domain.FrpTunnelStatusStopped, Mappings: domainMapping}},
		ApplicationDeploymentConfigs: []domain.Object{{"deploymentManagerServerId": "gateway"}},
	}
	if err := pluginRemovalGuard(state, instance); err != nil {
		t.Fatalf("直连隧道及部署管理节点不应继续引用网关: %v", err)
	}
}

func TestTinySLBUninstallClearsOnlyOwnSocket(t *testing.T) {
	for _, tc := range []struct {
		name, primary, fallback, wantPrimary, wantFallback string
		fail                                               bool
	}{
		{"清理本实例", "own", "own", "", "", false},
		{"保留新实例", "new", "new", "new", "new", false},
		{"清理过期回退", "new", "own", "new", "", false},
		{"保留新回退", "own", "new", "", "new", false},
		{"失败不清理", "own", "own", "own", "own", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			runtime, store, ctx := newFrpRuntime(t)
			seedFrpServer(t, ctx, store, true)
			instance := domain.Object{"id": "plugin-gateway", "serverId": "srv_gateway", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "version": "1.0.0", "config": domain.Object{}, "permissions": []string{}, "status": "running"}
			paths := map[string]string{"": "", "own": pluginRemoteRoot(instance) + "/rpc/plugin.sock", "new": "/opt/iquops/plugins/plugin-new/rpc/plugin.sock"}
			if err := store.MutateState(ctx, func(s *domain.State) error {
				s.PluginInstances = []domain.Object{instance}
				server := findObject(s.Servers, "srv_gateway")
				server["tinyslbSocket"] = paths[tc.primary]
				server["health"] = domain.Object{"metrics": domain.Object{"tinyslbSocket": paths[tc.fallback], "ssh": true}}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			executor := &fakePluginExecutor{}
			if tc.fail {
				executor.err = errors.New("PLUGIN_INSTANCE_IN_USE")
			}
			runtime.BuiltinPluginExecutor = executor
			task, err := runtime.RequestPluginOperation(ctx, "srv_gateway", PluginOperationInput{Action: "uninstall_plugin", InstanceID: "plugin-gateway"})
			if err != nil {
				t.Fatal(err)
			}
			_, err = runtime.executePluginTask(ctx, task)
			if (err != nil) != tc.fail {
				t.Fatalf("卸载结果不符: %v", err)
			}
			state, _ := store.LoadState(ctx)
			server := findObject(state.Servers, "srv_gateway")
			if stringValue(server["tinyslbSocket"]) != paths[tc.wantPrimary] || stringValue(serverRuntimeMetrics(server)["tinyslbSocket"]) != paths[tc.wantFallback] {
				t.Fatal("socket 清理越过了实例归属或保留了失效路径")
			}
			if serverRuntimeMetrics(server)["ssh"] != true || (len(state.PluginInstances) != 0) != tc.fail {
				t.Fatal("卸载修改了其他指标或实例记录未正确更新")
			}
		})
	}
}
