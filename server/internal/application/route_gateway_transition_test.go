package application

import (
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"testing"
)

func TestDeploymentConfigRejectsGatewayAndLeavesGatewayDraftUntouched(t *testing.T) {
	r, input := gatewayDraftFixture(t)
	ctx := t.Context()
	route, err := r.SaveGatewayRoute(ctx, "server_a", "", input)
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Store.MutateState(ctx, func(s *domain.State) error {
		s.Applications = []domain.Object{{"id": "deployment_one", "parentApplicationId": "app_one"}}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"server_a", ""} {
		if _, err = r.UpsertApplicationConfig(ctx, "deployment_one", domain.Object{"runtimeKind": "swarm", "gatewayServerId": id}); err == nil || err.Error() != "APPLICATION_DEPLOYMENT_CONFIG_INVALID" {
			t.Fatal("部署配置接收了网关标识", err)
		}
	}
	if _, err = r.UpsertApplicationConfig(ctx, "deployment_one", domain.Object{"runtimeKind": "swarm"}); err != nil {
		t.Fatal(err)
	}
	s, err := r.Store.LoadState(ctx)
	if err != nil || len(s.GatewayRoutes) != 1 || routeRevision(s.GatewayRoutes[0]) != routeRevision(route) || len(s.Tasks) != 0 {
		t.Fatal("部署配置改变了独立入口", err)
	}
}
