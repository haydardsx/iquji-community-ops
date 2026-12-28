package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
)

func discoveredFixture() domain.Object {
	return domain.Object{"clusterId": "cluster", "nodeId": "node", "remoteServerId": "original", "role": "manager", "status": "complete", "nodes": []domain.Object{{"nodeId": "node", "serverId": "original"}}, "applications": []domain.Object{{"projectId": "project_a", "projectName": "业务", "applicationId": "app_a", "applicationName": "网站", "revision": "rev1", "deploymentManagerServerId": "original", "config": domain.Object{"runtimeKind": "swarm", "sourceConfig": domain.Object{"provider": "image", "image": "example/web:1"}, "services": []domain.Object{{"slotKey": "main", "serviceName": "web", "serverId": "original"}}}, "services": []domain.Object{{"slotKey": "main", "serviceName": "web"}}}}}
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
			item["importState"] = importDeployment(s, s.Servers[0], remote, item, map[string]string{"original": "new_server"})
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
	if len(s.Applications) != 1 || len(s.Domains)+len(s.Certificates)+len(s.GatewayRoutes) != 0 || cfg["deploymentManagerServerId"] != "new_server" || objectSlice(cfg["services"])[0]["serverId"] != "new_server" {
		t.Fatal("重复识别或节点映射错误")
	}
	if objectMapFromAny(cfg["sourceConfig"])["image"] != "example/custom:2" || cfg["gatewayServerId"] != nil {
		t.Fatal("草稿或网关归属错误")
	}
	resources, err := r.ServerResources(ctx, "new_server")
	if err != nil || resources["applications"] != nil || len(s.ApplicationDeploymentConfigs) != 1 {
		t.Fatal("主机资料混入部署或底层配置丢失", err)
	}
}

func TestLegacyInventoryRequiresOwnership(t *testing.T) {
	s := domain.EmptyState()
	s.Servers = []domain.Object{{"id": "new", "sshHostFingerprint": "pinned"}}
	remote := discoveredFixture()
	item := objectSlice(remote["applications"])[0]
	delete(item, "projectId")
	item["importState"] = importDeployment(&s, s.Servers[0], remote, item, map[string]string{"original": "new"})
	if item["importState"] != "legacy" || len(s.Applications) > 0 {
		t.Fatal("未知项目不应自动认领")
	}
}

func TestDiscoveryBindingsRequireExplicitValues(t *testing.T) {
	app := domain.Object{"discoveryMissingBindings": []string{"sourceConfig.authSecretRef", "environmentVariables.TOKEN"}}
	cfg := domain.Object{"runtimeKind": "swarm", "sourceConfig": domain.Object{"provider": "git", "authSecretRef": "git-asset"}, "environmentVariables": []domain.Object{{"key": "TOKEN", "valueSource": "secret_ref"}}}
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
