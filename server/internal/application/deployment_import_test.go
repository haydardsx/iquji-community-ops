package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
)

func discoveredFixture() domain.Object {
	return domain.Object{"clusterId": "cluster", "nodeId": "node", "remoteServerId": "original", "role": "manager", "status": "complete", "nodes": []domain.Object{{"nodeId": "node", "serverId": "original"}}, "applications": []domain.Object{{"projectId": "project_a", "projectName": "业务", "applicationId": "app_a", "applicationName": "网站", "revision": "rev1", "deploymentManagerServerId": "original", "config": domain.Object{"sourceConfig": domain.Object{"provider": "image", "image": "example/web:1"}, "swarmRuntime": domain.Object{"services": []domain.Object{{"slotKey": "main", "serviceName": "web", "serverId": "original"}}}, "gatewayServerId": "original"}, "services": []domain.Object{{"slotKey": "main", "serviceName": "web"}}, "routes": []domain.Object{{"routeId": "route_a", "remoteRouteMarker": "1234567890abcdef12345678", "revision": "rev_route", "domains": []domain.Object{{"id": "domain_a", "name": "web.example.test", "tls": true, "certResolver": "iquops-le"}}, "rules": []domain.Object{{"path": "/", "pathHandling": "preserve"}}, "services": []domain.Object{{"slotKey": "main", "serviceName": "web", "weight": 1}}}}}}}
}

func TestDeploymentImportFreshLocalStateAndDraft(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	remote := discoveredFixture()
	for _, rev := range []string{"rev1", "rev1", "rev2"} {
		if err := store.MutateState(ctx, func(s *domain.State) error {
			if len(s.Servers) == 0 {
				s.Servers = []domain.Object{{"id": "new_server", "sshHostFingerprint": "verified"}}
			}
			item := objectSlice(remote["applications"])[0]
			if rev == "rev2" {
				cfg := findObjectBy(s.ApplicationDeploymentConfigs, "applicationId", "app_a")
				objectMapFromAny(cfg["sourceConfig"])["image"] = "example/custom:2"
				item["revision"] = "rev2"
			}
			mergeDiscovery(s, s.Servers[0], remote)
			if rev == "rev2" && (item["importState"] != "conflict" || len(objectStringSlice(item["differences"])) == 0) {
				t.Fatalf("未识别配置冲突：%v", item["importState"])
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	s, err := store.LoadState(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg := s.ApplicationDeploymentConfigs[0]
	if len(s.Applications) != 1 || len(s.Routes) != 1 || len(s.Domains) != 1 || len(s.Certificates) != 1 || cfg["deploymentManagerServerId"] != "new_server" || objectSlice(objectMapFromAny(cfg["swarmRuntime"])["services"])[0]["serverId"] != "new_server" {
		t.Fatal("重复识别或节点映射错误")
	}
	if _, err := routeDomainSnapshot(s, s.Domains[0], "new_server"); err != nil {
		t.Fatal(err)
	}
	if objectMapFromAny(cfg["sourceConfig"])["image"] != "example/custom:2" || objectMapFromAny(s.Routes[0]["lastApplied"])["gatewayServerId"] != "new_server" {
		t.Fatal("草稿或网关归属错误")
	}
	resources, err := r.ServerResources(ctx, "new_server")
	if err != nil || len(objectSlice(resources["applications"])) != 1 {
		t.Fatal("服务器关联部署缺失", err)
	}
}

func TestLegacyInventoryRequiresOwnership(t *testing.T) {
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "new", "sshHostFingerprint": "pinned"}}
	remote := discoveredFixture()
	item := objectSlice(remote["applications"])[0]
	delete(item, "projectId")
	mergeDiscovery(&s, s.Servers[0], remote)
	if item["importState"] != "legacy" || len(s.Applications) > 0 {
		t.Fatal("未知项目不应自动认领")
	}
}

func TestLegacyRouteDraftRetainsGatewayMarker(t *testing.T) {
	r, store, ctx := newTaskTestRuntime(t)
	remote := discoveredFixture()
	observed := objectSlice(objectSlice(remote["applications"])[0]["routes"])[0]
	delete(observed, "routeId")
	if err := store.MutateState(ctx, func(s *domain.State) error {
		s.Servers = []domain.Object{{"id": "new", "sshHostFingerprint": "pinned"}}
		mergeDiscovery(s, s.Servers[0], remote)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	marker := stringValue(observed["remoteRouteMarker"])
	route, err := r.UpsertApplicationRoute(ctx, "app_a", "route_recovered_"+marker, domain.Object{
		"domainIds": []string{"domain_a"}, "services": observed["services"], "disabled": false,
		"rules": []domain.Object{{"path": "/api", "pathHandling": "preserve"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if deploymentRouteMarker(route) != marker {
		t.Fatal("保存旧路由草稿时丢失了网关文件标识")
	}
}

func TestDiscoveryBindingsRequireExplicitValues(t *testing.T) {
	app := domain.Object{"discoveryMissingBindings": []string{"sourceConfig.authSecretRef", "environmentVariables.TOKEN"}}
	cfg := domain.Object{"sourceConfig": domain.Object{"provider": "git", "authSecretRef": "git-asset"}, "environmentVariables": []domain.Object{{"key": "TOKEN", "valueSource": "secret_ref"}}}
	discoveryBindingsAfterSave(app, cfg, cfg)
	if refs := objectStringSlice(app["discoveryMissingBindings"]); len(refs) != 1 || refs[0] != "environmentVariables.TOKEN" {
		t.Fatal(refs)
	}
	objectSlice(cfg["environmentVariables"])[0]["secretRef"] = "application-asset"
	discoveryBindingsAfterSave(app, cfg, cfg)
	if len(objectStringSlice(app["discoveryMissingBindings"])) != 0 {
		t.Fatal("补绑有效凭据后应可继续发布")
	}
}
