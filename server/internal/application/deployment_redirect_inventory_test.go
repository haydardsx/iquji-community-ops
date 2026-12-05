package application

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func inventoryUpgradeFixture(t *testing.T) (string, string) {
	t.Helper()
	input := RouteRuntimeInput{Route: domain.Object{"id": "redirect-original-domain"}, Revision: routeRevision("original-upgrade"), Domains: []domain.Object{{"name": "site.example.test"}}, Redirect: domain.Object{"scheme": "https", "targetHost": "site.example.test", "mode": "permanent"}}
	raw, err := buildDomainRedirectRoute(input)
	if err != nil {
		t.Fatal(err)
	}
	return deploymentRouteMarker(input.Route), string(raw)
}

func TestInventoryUpgradeSurvivesDiscoveryAndGatewayAdoption(t *testing.T) {
	ctx := context.Background()
	marker, raw := inventoryUpgradeFixture(t)
	appInput := RouteRuntimeInput{Route: domain.Object{"id": "route-web"}, ApplicationID: "app-web", Revision: routeRevision("web-config"), Domains: []domain.Object{{"id": "domain-web", "name": "site.example.test", "tls": true}}, Rules: []domain.Object{{"path": "/", "pathHandling": "preserve"}}, CertResolver: "iquops-le"}
	appRaw, err := buildTraefikRoute(appInput, []domain.Object{{"name": "web", "port": 8080, "weight": 1}})
	if err != nil {
		t.Fatal(err)
	}
	app := domain.Object{"id": "app-web", "applicationId": "app-web", "services": []domain.Object{{"serviceName": "web", "slotKey": "main", "ports": []domain.Object{{"name": "http", "protocol": "http", "containerPort": 8080}}}}, "routes": []domain.Object{}}
	client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case strings.Contains(command, "/route-*.yml"):
			return "route-" + marker + ".yml\nroute-" + deploymentRouteMarker(appInput.Route) + ".yml\n__IQUOPS_OK__", 0
		case strings.Contains(command, "route-"+marker+".yml"):
			return raw + "\n__IQUOPS_OK__", 0
		case strings.Contains(command, "route-"+deploymentRouteMarker(appInput.Route)+".yml"):
			return string(appRaw) + "\n__IQUOPS_OK__", 0
		default:
			return "", 1
		}
	})
	if err := readInventoryRoutes(ctx, client, []domain.Object{app}, "remote-node"); err != nil {
		t.Fatal(err)
	}
	observed := objectSlice(app["routes"])[0]
	if objectMapFromAny(objectSlice(observed["domains"])[0]["legacyUpgrade"])["remoteRouteMarker"] != marker {
		t.Fatal("先读取的独立跳转未关联到同网关应用域名")
	}
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	server := state.Servers[0]
	server["health"] = domain.Object{"metrics": domain.Object{"swarm": true, "swarmVerificationStatus": "verified", "swarmClusterId": "cluster"}}
	state.Applications = []domain.Object{app}
	state.ApplicationDeploymentConfigs = []domain.Object{{"applicationId": "app-web", "deploymentManagerServerId": "srv_gateway", "gatewayServerId": "srv_gateway", "swarmRuntime": domain.Object{"services": []domain.Object{{"slotKey": "main", "serviceName": "web"}}, "ports": []domain.Object{{"name": "http", "protocol": "http", "targetPort": 8080}}, "readiness": domain.Object{"path": "/ready", "statusCodes": []int{200}}}}}
	if !importDeploymentRoute(&state, app, observed, "cluster", map[string]string{"remote-node": "srv_gateway"}, server, "iquops-le") {
		t.Fatal("应用入口恢复失败")
	}
	asset := state.Domains[0]
	if !inheritedDomainUpgrade(asset, "srv_gateway") || inheritedDomainUpgrade(asset, "unrelated-gateway") {
		t.Fatal("恢复的 HTTPS 升级丢失或跨网关生效")
	}
	input, err := runtime.routeRuntimeInput(ctx, state, state.Routes[0], false, domain.Task{})
	if err != nil || input.Domains[0]["inheritedUpgrade"] != true {
		t.Fatal("新应用修订没有继承现场 HTTPS 升级", err)
	}
	// 通过实际入口声明构造函数检查协议字段，重定向本身不需要后端 SSH 盘点。
	input.Redirect = domain.Object{"scheme": "https", "targetHost": "site.example.test", "mode": "permanent"}
	spec, err := tinySLBRouteSpec(ctx, nil, input)
	if err != nil || !spec.Domains[0].Upgrade {
		t.Fatal("Provider 声明丢失 HTTPS 升级", err)
	}
	redirect, err := runtime.redirectRuntimeInput(ctx, state, asset, objectMapFromAny(asset["redirect"]), nil, domain.Task{})
	if err != nil || deploymentRouteMarker(redirect.Route) != marker {
		t.Fatal("域名跳转接管没有沿用原文件标识", err)
	}
	if snapshot := routeRuntimeSnapshot(redirect); snapshot["remoteRouteMarker"] != marker {
		t.Fatal("新快照丢失已接管文件归属")
	}
	adoptionClient, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		if strings.Contains(command, "route-"+marker+".yml") {
			return raw + "\n__IQUOPS_OK__", 0
		}
		return "", 1
	})
	if legacy, err := prepareGatewayAdoption(ctx, adoptionClient, redirect, false); err != nil || !legacy {
		t.Fatal("恢复后的域名无法按旧修订安全接管", err)
	}
}

func TestInventoryUpgradeRejectsUnownedOrDifferentRules(t *testing.T) {
	marker, raw := inventoryUpgradeFixture(t)
	prefix := "iquops-" + marker
	cases := map[string]func(domain.Object){
		"错误归属": func(d domain.Object) {
			objectMapFromAny(objectMapFromAny(objectMapFromAny(objectMapFromAny(d["http"])["middlewares"])[prefix+"-revision"])["headers"])["customResponseHeaders"] = domain.Object{"X-IQuOps-Route": "other:" + routeRevision("revision")}
		},
		"跨域跳转": func(d domain.Object) {
			objectMapFromAny(objectMapFromAny(d["http"])["middlewares"])[prefix+"-redirect"] = redirectMiddleware("site.example.test", domain.Object{"scheme": "https", "targetHost": "other.example.test", "mode": "permanent"})
		},
		"临时跳转": func(d domain.Object) {
			objectMapFromAny(objectMapFromAny(d["http"])["middlewares"])[prefix+"-redirect"] = redirectMiddleware("site.example.test", domain.Object{"scheme": "https", "targetHost": "site.example.test", "mode": "temporary"})
		},
		"额外规则": func(d domain.Object) {
			objectMapFromAny(objectMapFromAny(d["http"])["routers"])["other"] = domain.Object{"rule": "PathPrefix(`/`)"}
		},
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			var document domain.Object
			_ = json.Unmarshal([]byte(raw), &document)
			change(document)
			encoded, _ := json.Marshal(document)
			if parseInventoryUpgrade(marker, string(encoded)) != nil {
				t.Fatal("未知或不同语义的配置被误认为受管同域升级")
			}
		})
	}
}

func TestInventoryUpgradePreservesUserDraftAndRemoteFacts(t *testing.T) {
	marker, raw := inventoryUpgradeFixture(t)
	observed := domain.Object{"legacyUpgrade": parseInventoryUpgrade(marker, raw)}
	draft := domain.Object{"targetDomainId": "other", "gatewayServerId": "other-gateway", "scheme": "https", "mode": "temporary"}
	asset := domain.Object{"id": "local-domain", "name": "site.example.test", "redirect": draft}
	importInventoryUpgrade(asset, observed, nil, "gateway", "cluster", nil)
	if deploymentDigest(asset["redirect"]) != deploymentDigest(draft) || objectMapFromAny(asset["redirectRuntime"])["status"] != "pending" {
		t.Fatal("现场发现覆盖用户未发布的跳转草稿")
	}
	prior := domain.Object{"status": "active", "lastApplied": domain.Object{"gatewayServerId": "existing", "revision": "current"}}
	asset["redirectRuntime"] = prior
	importInventoryUpgrade(asset, observed, nil, "gateway", "cluster", nil)
	if deploymentDigest(asset["redirectRuntime"]) != deploymentDigest(prior) {
		t.Fatal("发现覆盖了已经纳管的跳转状态")
	}
}

func TestRecoveredRedirectRejectsChangedRemoteRevision(t *testing.T) {
	marker, raw := inventoryUpgradeFixture(t)
	old := parseInventoryUpgrade(marker, raw)
	input := RouteRuntimeInput{
		Route:   domain.Object{"id": "redirect-local", "remoteRouteMarker": marker, "lastApplied": domain.Object{"gatewayServerId": "gateway", "revision": old["revision"]}},
		Gateway: domain.Object{"id": "gateway"}, Revision: routeRevision("next"),
	}
	for _, changed := range []bool{false, true} {
		actual := raw
		if changed {
			actual = strings.ReplaceAll(raw, stringValue(old["revision"]), routeRevision("other-client"))
		}
		client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
			if strings.HasPrefix(command, "test ! -e ") {
				return "", 0
			}
			if strings.Contains(command, "route-"+marker+".yml") {
				return actual + "\n__IQUOPS_OK__", 0
			}
			t.Error("跳转归属检查出现非只读命令", command)
			return "", 1
		})
		for _, removing := range []bool{false, true} {
			err := checkRecoveredRoute(context.Background(), client, input, removing)
			if !changed && err != nil || changed && (err == nil || err.Error() != "DEPLOYMENT_ROUTE_CONFLICT") {
				t.Fatal("恢复跳转的更新或删除未正确保护远端修订", changed, removing, err)
			}
		}
	}
}

func TestRecoveredRedirectRetryKeepsAppliedAndPendingOwnership(t *testing.T) {
	runtime, store, ctx := newFrpRuntime(t)
	seedFrpServer(t, ctx, store, true)
	state, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	marker, raw := inventoryUpgradeFixture(t)
	old := parseInventoryUpgrade(marker, raw)
	source := domain.Object{"id": "local-domain", "name": "site.example.test", "redirectRuntime": domain.Object{
		"lastApplied":   domain.Object{"gatewayServerId": "srv_gateway", "remoteRouteMarker": marker, "revision": old["revision"]},
		"pendingRemote": domain.Object{"gatewayServerId": "srv_gateway", "remoteRouteMarker": marker, "revision": routeRevision("pending")},
	}}
	state.Domains = []domain.Object{source}
	draft := domain.Object{"gatewayServerId": "srv_gateway", "targetDomainId": source["id"], "scheme": "https", "mode": "permanent"}
	input, err := runtime.redirectRuntimeInput(ctx, state, source, draft, nil, domain.Task{})
	if err != nil || len(possibleRouteSnapshots(input.Route)) != 2 {
		t.Fatal("跳转重试丢失实际生效或待同步快照", input.Route, err)
	}
	client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		if strings.Contains(command, "route-"+marker+".yml") {
			return raw + "\n__IQUOPS_OK__", 0
		}
		return "", 1
	})
	if legacy, err := prepareGatewayAdoption(ctx, client, input, false); err != nil || !legacy {
		t.Fatal("失败后仍保留旧修订的入口无法安全重试接管", legacy, err)
	}
}
