package application

import (
	"context"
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

func TestRecoveredRedirectRejectsChangedRemoteRevision(t *testing.T) {
	marker, raw := inventoryUpgradeFixture(t)
	input := RouteRuntimeInput{
		Route:   domain.Object{"id": "redirect-local", "remoteRouteMarker": marker, "lastApplied": domain.Object{"runtimeKind": "swarm", "gatewayServerId": "gateway", "revision": routeRevision("original-upgrade")}},
		Gateway: domain.Object{"id": "gateway"}, Revision: routeRevision("next"),
	}
	for _, changed := range []bool{false, true} {
		actual := raw
		if changed {
			actual = strings.ReplaceAll(raw, routeRevision("original-upgrade"), routeRevision("other-client"))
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
	source := domain.Object{"id": "local-domain", "name": "site.example.test", "redirectRuntime": domain.Object{
		"lastApplied":   domain.Object{"runtimeKind": "swarm", "gatewayServerId": "srv_gateway", "remoteRouteMarker": marker, "revision": routeRevision("original-upgrade")},
		"pendingRemote": domain.Object{"runtimeKind": "swarm", "gatewayServerId": "srv_gateway", "remoteRouteMarker": marker, "revision": routeRevision("pending")},
	}}
	state.Domains = []domain.Object{source}
	draft := domain.Object{"runtimeKind": "swarm", "gatewayServerId": "srv_gateway", "targetDomainId": source["id"], "scheme": "https", "mode": "permanent"}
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
