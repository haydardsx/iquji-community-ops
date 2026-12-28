package application

import (
	"errors"
	"slices"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func validateArchivedGatewayRoute(payload domain.BackupPayload, route domain.BackupGatewayRoute) error {
	if payload.Projects == nil || payload.DomainsCertificates == nil || !applicationResourceName.MatchString(route.ID) || findObject(payload.Servers.Servers, route.ServerID) == nil {
		return errors.New("GATEWAY_ROUTE_INVALID")
	}
	// 草稿关联的域名可能随后从服务器解绑。归档要求资产存在，发布时再核对当前关联。
	state := domain.State{ApplicationAssets: payload.Projects.ApplicationAssets, Domains: payload.DomainsCertificates.Domains}
	return validateGatewayRoute(state, "", route.GatewayRouteInput)
}

func (plan *restoreObjectPlan) prepareGatewayRoutes(current domain.State, routes []domain.GatewayRoute, occupied map[string]bool, uploadID string) {
	for _, route := range routes {
		source := route.ID
		plan.selectedID[source] = true
		route.ServerID = mappedRestoreString(route.ServerID, plan.idMap, nil)
		route.ApplicationID = mappedRestoreString(route.ApplicationID, plan.assetMap, nil)
		route.DomainIDs = slices.Clone(route.DomainIDs)
		for i, id := range route.DomainIDs {
			route.DomainIDs[i] = mappedRestoreString(id, plan.idMap, nil)
		}
		if occupied[source] {
			// 仅同一服务器、同一应用的同一入口可以覆盖。其余冲突分配新标识。
			existing := gatewayRouteByID(current, route.ServerID, source)
			if existing == nil || existing.ApplicationID != route.ApplicationID {
				route.ID = uniqueRestoredObjectID("gateway_route", source, uploadID, occupied)
				plan.idMap[source] = route.ID
			}
			plan.conflicts = append(plan.conflicts, domain.RestoreConflict{
				ID:   stableRestoreID("conflict", "gateway_route", source, route.ID),
				Kind: "gateway_route", SourceID: source, DestinationID: route.ID, NaturalKey: route.Name,
				ReasonCodes: []string{"ID_CONFLICT"}, Summary: "目标中已存在相同标识的网关入口",
			})
		}
		occupied[route.ID], plan.selectedID[route.ID] = true, true
		plan.gatewayRoutes = append(plan.gatewayRoutes, route)
	}
}

func (plan restoreObjectPlan) restoreGatewayRoutes(state *domain.State) {
	for _, route := range plan.gatewayRoutes {
		route.ApplicationName = stringValue(findObject(state.ApplicationAssets, route.ApplicationID)["name"])
		route.UpdatedAt = domain.Now()
		if local := gatewayRouteByID(*state, route.ServerID, route.ID); local != nil {
			// 覆盖草稿仍保留本地网关已发布的修订，以便撤销远端规则。
			route.Applied, route.Pending = local.Applied, local.Pending
			*local = route
		} else {
			state.GatewayRoutes = append(state.GatewayRoutes, route)
		}
	}
}
