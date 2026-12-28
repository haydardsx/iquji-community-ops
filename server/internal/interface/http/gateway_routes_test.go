package httpapi

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"net/http"
	"testing"
)

func TestGatewayRoutesStrictContractAndTaskConfirmation(t *testing.T) {
	api := newTestAPI(t)
	err := api.store.MutateState(t.Context(), func(s *domain.State) error {
		s.PluginInstances = []domain.Object{{"id": "instance_a", "serverId": "server_a", "pluginId": "iquops-tinyslb", "packageId": "iquops-tinyslb@1.0.0", "status": "running", "health": domain.Object{"status": "healthy"}, "config": domain.Object{"driver": "traefik"}}}
		s.Servers = []domain.Object{{"id": "server_a", "tinyslbSocket": "/opt/iquops/plugins/instance_a/rpc/plugin.sock", "health": domain.Object{"metrics": domain.Object{"ssh": true, "docker": true}}}}
		s.ApplicationAssets = []domain.Object{{"id": "app_a", "name": "门户"}}
		s.Domains = []domain.Object{{"id": "domain_a", "name": "portal.example.test", "serverIds": []string{"server_a"}}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	const root = "/servers/server_a/gateway/routes"
	input := domain.Object{"applicationId": "app_a", "name": "入口", "domainIds": []string{"domain_a"}, "rules": []domain.Object{{"path": "/", "pathHandling": "preserve"}}, "upstreams": []domain.Object{{"id": "one", "name": "静态站点", "protocol": "http", "address": "192.0.2.4", "port": 8080, "weight": 1}}, "deploymentId": "forbidden"}
	resp := api.request(t, http.MethodPost, root, input)
	if resp.StatusCode != 400 {
		t.Fatalf("错误接受部署标识 %d", resp.StatusCode)
	}
	resp.Body.Close()
	delete(input, "deploymentId")
	route := decodeTestJSON[domain.GatewayRoute](t, api.request(t, http.MethodPost, root, input))
	if route.ID == "" || route.Status != "draft" {
		t.Fatalf("草稿创建失败 %#v", route)
	}
	input["name"] = "新入口"
	updated := decodeTestJSON[domain.GatewayRoute](t, api.request(t, http.MethodPut, root+"/"+route.ID, input))
	if updated.ID != route.ID || updated.Name != "新入口" {
		t.Fatalf("草稿更新失败 %#v", updated)
	}
	routes := decodeTestJSON[struct {
		Items []domain.GatewayRoute `json:"items"`
	}](t, api.request(t, http.MethodGet, root, nil))
	if len(routes.Items) != 1 || routes.Items[0].ID != route.ID {
		t.Fatal("服务器入口列表异常")
	}
	for _, op := range []struct{ method, path, action string }{{http.MethodPost, "/publish", "apply_gateway_route"}, {http.MethodDelete, "", "delete_gateway_route"}} {
		task := decodeTestJSON[domain.OperationRun](t, api.request(t, op.method, root+"/"+route.ID+op.path, domain.Object{}))
		if task.TargetKind != "gateway_route" || task.TargetID != route.ID || task.Action != op.action {
			t.Fatalf("操作目标不匹配 %#v", task)
		}
		if _, err := api.runtime.CancelTask(t.Context(), task.ID); err != nil {
			t.Fatal(err)
		}
	}
}
