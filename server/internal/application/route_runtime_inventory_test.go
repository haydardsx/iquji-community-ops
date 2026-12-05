package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestGatewayInventorySeparatesCurrentAndRetainedGenerations(t *testing.T) {
	app := domain.Object{"id": "app_a", "projectId": "project_a", "name": "App"}
	manifest := func(name string) string {
		raw, err := encodedDeploymentManifest(buildDeploymentManifest(domain.EmptyState(), app, domain.Object{"deploymentManagerServerId": "server_a", "sourceConfig": domain.Object{"provider": "image", "image": "example/app:1"}, "swarmRuntime": domain.Object{"services": []domain.Object{{"slotKey": "web", "serviceName": name, "replicas": 1}}}}))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	row := func(id, name, raw string) domain.Object {
		return domain.Object{"owner": "iquops", "applicationId": "app_a", "serviceId": id, "serviceName": name, "slotKey": "web", "manifest": raw, "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}}
	}
	rows := []domain.Object{row("old", "web-old", manifest("web-old")), row("new", "web-new", manifest("web-new"))}
	status := gateway.Status{Applications: map[string]gateway.AppliedRevision{"app_a": {Revision: "generation-new"}}, Routes: map[string]gateway.RouteSpec{"route": {ApplicationID: "app_a", Sources: []gateway.BackendSource{{ServiceID: "new", SlotKey: "web", LogicalServiceName: "web", Generation: "generation-new"}}}}}
	groups := groupGatewayDeployments(rows, nil, "server_a", status)
	if len(groups) != 1 || groups[0]["conflict"] != nil {
		t.Fatalf("正常双代被判冲突: %v", groups)
	}
	generations := objectMapFromAny(groups[0]["deploymentGenerations"])
	if objectMapFromAny(generations["current"])["id"] != "generation-new" || objectSlice(groups[0]["services"])[0]["serviceId"] != "new" {
		t.Fatal("未选择网关实际当前代")
	}
	if objectSlice(objectMapFromAny(objectMapFromAny(groups[0]["config"])["swarmRuntime"])["services"])[0]["serviceName"] != "web" {
		t.Fatal("恢复配置应引用逻辑槽位服务名")
	}
	if objectSlice(objectMapFromAny(generations["previous"])["services"])[0]["serviceId"] != "old" {
		t.Fatal("旧代未保留")
	}
}
func TestGatewayInventoryPreservesIdentityAndProvider(t *testing.T) {
	app := domain.Object{"applicationId": "app_a", "services": []domain.Object{{"serviceId": "svc1", "serviceName": "web-g-new"}}}
	mark := routeRevision("route_a")
	status := gateway.Status{Applications: map[string]gateway.AppliedRevision{"app_a": {Revision: "gen1"}}, Routes: map[string]gateway.RouteSpec{"r": {ID: "route_a", ApplicationID: "app_a", Marker: mark, Revision: "rev1", Domains: []gateway.Domain{{ID: "domain_a", Name: "app.example.com", TLS: true}}, Rules: []gateway.PathRule{{Path: "/", PathHandling: "preserve"}}, Sources: []gateway.BackendSource{{ServiceID: "svc1", SlotKey: "web", PortName: "http", Weight: 100, LogicalServiceName: "web"}}}}}
	markers := appendGatewayInventoryRoutes([]domain.Object{app}, status, "server_a")
	routes := objectSlice(app["routes"])
	if !markers[mark] || len(routes) != 1 || routes[0]["routeId"] != "route_a" || routes[0]["provider"] != "single_node" || objectSlice(routes[0]["domains"])[0]["id"] != "domain_a" {
		t.Fatalf("路由身份丢失: %v", routes)
	}
}

func TestGatewayInventoryKeepsGenerationIdentityAfterRouteEdit(t *testing.T) {
	rows := []domain.Object{{"owner": "iquops", "applicationId": "app_a", "serviceId": "svc1", "serviceName": "web-new", "slotKey": "web", "mode": domain.Object{"Replicated": domain.Object{"Replicas": 1}}}}
	status := gateway.Status{Applications: map[string]gateway.AppliedRevision{"app_a": {Revision: "edited-route"}}, Routes: map[string]gateway.RouteSpec{"route": {ApplicationID: "app_a", Sources: []gateway.BackendSource{{ServiceID: "svc1", SlotKey: "web", Generation: "generation-new"}}}}}
	groups := groupGatewayDeployments(rows, nil, "server_a", status)
	current := objectMapFromAny(objectMapFromAny(groups[0]["deploymentGenerations"])["current"])
	if current["id"] != "generation-new" || current["routeRevision"] != "edited-route" {
		t.Fatalf("代际身份不应随普通路由更新改变: %v", current)
	}
}
