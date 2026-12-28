package application

import (
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestGatewayRouteConsumerRequiresMatchingBusinessReference(t *testing.T) {
	state := domain.State{
		Servers:       []domain.Object{{"id": "build", "name": "Build server", "jenkinsAccess": domain.Object{"applied": domain.Object{"runtimeKind": "swarm", "bindingId": "binding", "gatewayServerId": "edge"}}}},
		FrpTunnels:    []domain.FrpTunnel{{ID: "tunnel", Name: "Preview"}},
		FrpTunnelRuns: []domain.FrpTunnelRun{{ID: "old-run", TunnelID: "tunnel", ServerID: "frps", GatewayServerID: "edge", Mappings: []domain.FrpTunnelMapping{{Name: "web", PublicDomain: "preview.example.com"}}}},

		GatewayRoutes: []domain.GatewayRoute{{ID: "app-route", ServerID: "edge", GatewayRouteInput: domain.GatewayRouteInput{ApplicationID: "app", DomainIDs: []string{"domain"}}}},
		Domains:       []domain.Object{{"id": "domain", "name": "example.com", "redirect": domain.Object{"runtimeKind": "swarm", "gatewayServerId": "edge"}}},
	}
	for _, test := range []struct {
		name, server, plugin, resource string
		route                          gateway.RouteSpec
	}{
		{"部署插件持有的入口", "edge", "iquops-deploy", "build", gateway.RouteSpec{ID: "jenkins-binding", ApplicationID: "jenkins:build", Revision: routeRevision("binding")}},
		{"跨网关不能借用引用", "other", "", "", gateway.RouteSpec{ID: "jenkins-binding", ApplicationID: "jenkins:build", Revision: routeRevision("binding")}},
		{"过期绑定不能冒用名称", "edge", "", "", gateway.RouteSpec{ID: "jenkins-stale", ApplicationID: "jenkins:build", Revision: "old"}},
		{"穿透历史运行定位原隧道", "edge", "iquops-frps", "tunnel", gateway.RouteSpec{ID: "old-run:mapping:web", ApplicationID: "frp:old-run"}},
		{"穿透控制入口", "edge", "iquops-frps", "tunnel", gateway.RouteSpec{ID: "old-run:control", ApplicationID: "frp:old-run"}},
		{"未知映射不猜测用途", "edge", "", "", gateway.RouteSpec{ID: "old-run:mapping:missing", ApplicationID: "frp:old-run"}},
		{"网关应用入口", "edge", "iquops-tinyslb", "app-route", gateway.RouteSpec{ID: "app-route", ApplicationID: "gateway:app"}},
		{"域名跳转", "edge", "iquops-tinyslb", "domain", gateway.RouteSpec{ID: "redirect-domain", ApplicationID: "domain:redirect-domain"}},
		{"未知来源保持未知", "edge", "", "", gateway.RouteSpec{ID: "route", ApplicationID: "external"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			got := gatewayRouteConsumer(state, test.server, test.route)
			if test.plugin == "" {
				if got != nil {
					t.Fatalf("未核对来源不能生成导航目标: %v", got)
				}
				return
			}
			if got["pluginId"] != test.plugin || got["resourceId"] != test.resource {
				t.Fatalf("业务归属不匹配: %v", got)
			}
		})
	}
}
