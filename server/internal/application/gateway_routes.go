package application

import (
	"context"
	"errors"
	"net"
	"net/url"
	"slices"
	"strings"
	"unicode"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func gatewayRouteByID(state domain.State, serverID, routeID string) *domain.GatewayRoute {
	for i := range state.GatewayRoutes {
		route := &state.GatewayRoutes[i]
		if route.ID == routeID && route.ServerID == serverID {
			return route
		}
	}
	return nil
}

func activeGatewayRouteTask(state domain.State, id string) *domain.Task {
	for i := range state.Tasks {
		t := &state.Tasks[i]
		if t.TargetKind == "gateway_route" && t.TargetID == id && domain.IsTaskActive(t.Status) {
			return t
		}
	}
	return nil
}

func (r *Runtime) GatewayRoutes(ctx context.Context, serverID string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if findObject(state.Servers, serverID) == nil {
		return nil, errors.New("SERVER_NOT_FOUND")
	}
	items := []domain.GatewayRoute{}
	for _, route := range state.GatewayRoutes {
		if route.ServerID != serverID {
			continue
		}
		if activeGatewayRouteTask(state, route.ID) != nil {
			route.Status = "pending"
		}
		route.ApplicationName = stringValue(findObject(state.ApplicationAssets, route.ApplicationID)["name"])
		items = append(items, route)
	}
	return domain.Object{"items": items}, nil
}

func validateGatewayRoute(state domain.State, serverID string, input domain.GatewayRouteInput) error {
	if findObject(state.ApplicationAssets, input.ApplicationID) == nil {
		return errors.New("APPLICATION_NOT_FOUND")
	}
	if len(input.DomainIDs) == 0 {
		return errors.New("ROUTE_DOMAIN_REQUIRED")
	}
	if len(input.DomainIDs) > 100 || len(input.Rules) > 100 || len(input.Upstreams) > 100 || len(input.Name) > 256 || strings.IndexFunc(input.Name, unicode.IsControl) >= 0 {
		return errors.New("GATEWAY_ROUTE_INVALID")
	}
	seen := map[string]bool{}
	for _, id := range input.DomainIDs {
		asset := findObject(state.Domains, id)
		if seen[id] || !validDomainName(stringValue(asset["name"])) || serverID != "" && !slices.Contains(objectStringSlice(asset["serverIds"]), serverID) {
			return errors.New("GATEWAY_DOMAIN_INVALID")
		}
		seen[id] = true
	}
	if len(input.Rules) == 0 {
		return errors.New("ROUTE_RULE_REQUIRED")
	}
	seen = map[string]bool{}
	for _, rule := range input.Rules {
		_, err := url.ParseRequestURI(rule.Path)
		if err != nil || !validRoutePath(rule.Path) || seen[rule.Path] || strings.HasPrefix(rule.Path, "/.well-known/acme-challenge/") || (rule.PathHandling != "preserve" && rule.PathHandling != "strip_prefix") {
			return errors.New("GATEWAY_RULE_INVALID")
		}
		seen[rule.Path] = true
	}
	if len(input.Upstreams) == 0 {
		return errors.New("GATEWAY_TARGET_REQUIRED")
	}
	seen = map[string]bool{}
	for _, target := range input.Upstreams {
		if seen[target.ID] || strings.TrimSpace(target.ID) == "" || len(target.ID) > 160 || len(target.Name) > 256 || strings.IndexFunc(target.ID+target.Name, unicode.IsControl) >= 0 ||
			(net.ParseIP(target.Address) == nil && !validDomainName(target.Address) && !domainLabelPattern.MatchString(target.Address)) ||
			(target.Protocol != "http" && target.Protocol != "https") || target.Port < 1 || target.Port > 65535 || target.Weight < 1 || target.Weight > 1000 {
			return errors.New("GATEWAY_TARGET_INVALID")
		}
		seen[target.ID] = true
	}
	return nil
}

func (r *Runtime) SaveGatewayRoute(ctx context.Context, serverID, id string, input domain.GatewayRouteInput) (domain.GatewayRoute, error) {
	var saved domain.GatewayRoute
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if _, err := readyGatewayInstance(*state, serverID); err != nil {
			return err
		}
		input.Name = strings.TrimSpace(input.Name)
		for i, target := range input.Upstreams {
			host := strings.ToLower(strings.TrimSpace(target.Address))
			if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") && net.ParseIP(host[1:len(host)-1]) != nil {
				host = host[1 : len(host)-1]
			}
			input.Upstreams[i].Address = host
		}
		if err := validateGatewayRoute(*state, serverID, input); err != nil {
			return err
		}
		input.ApplicationName = stringValue(findObject(state.ApplicationAssets, input.ApplicationID)["name"])
		if input.Name == "" {
			input.Name = input.ApplicationName
		}
		route := gatewayRouteByID(*state, serverID, id)
		if id == "" {
			state.GatewayRoutes = append(state.GatewayRoutes, domain.GatewayRoute{ID: domain.NewID("gateway_route"), ServerID: serverID})
			route = &state.GatewayRoutes[len(state.GatewayRoutes)-1]
		} else {
			if route == nil {
				return errors.New("ROUTE_NOT_FOUND")
			}
			if active := activeGatewayRouteTask(*state, id); active != nil {
				return &TaskAlreadyActiveError{ActiveTaskID: active.ID}
			}
			if route.ApplicationID != input.ApplicationID {
				return errors.New("GATEWAY_ROUTE_INVALID")
			}
		}
		route.GatewayRouteInput = input
		route.UpdatedAt, route.Status, route.LastError = domain.Now(), "draft", ""
		saved = *route
		state.OperationLogs = append(state.OperationLogs, newOperationLog("save_gateway_route", "gateway_route", route.ID, "succeeded", "已保存网关入口草稿", ""))
		return nil
	})
	return saved, err
}
