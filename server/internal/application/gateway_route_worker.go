package application

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func gatewayRouteSpec(state domain.State, route domain.GatewayRoute) (gateway.RouteSpec, error) {
	if err := validateGatewayRoute(state, route.ServerID, route.GatewayRouteInput); err != nil {
		return gateway.RouteSpec{}, err
	}
	spec := gateway.RouteSpec{ID: route.ID, ApplicationID: "gateway:" + route.ApplicationID}
	for _, id := range route.DomainIDs {
		asset := findObject(state.Domains, id)
		bound, err := routeDomainSnapshot(state, asset, route.ServerID)
		if err != nil {
			return spec, err
		}
		scheme := "http"
		if bound["tls"] == true {
			scheme = "https"
		}
		if jenkinsDomainInUse(state, id, "") || redirectBlocksBackend(asset, scheme) {
			return spec, errors.New("DOMAIN_REDIRECT_HOST_IN_USE")
		}
		spec.Domains = append(spec.Domains, gateway.Domain{ID: id, Name: stringValue(bound["name"]), TLS: bound["tls"] == true})
	}
	for _, rule := range route.Rules {
		spec.Rules = append(spec.Rules, gateway.PathRule{Path: rule.Path, PathHandling: rule.PathHandling})
	}
	for _, target := range route.Upstreams {
		spec.Targets = append(spec.Targets, gateway.BackendTarget{ID: target.ID, SlotKey: target.ID, Address: target.Address, Port: target.Port, Scheme: target.Protocol, Weight: target.Weight, State: "active", Health: gateway.HealthPolicy{Protocol: "tcp"}})
	}
	spec.Revision = routeRevision(spec)
	return spec, nil
}

func (r *Runtime) CreateGatewayRouteOperation(ctx context.Context, serverID, id string, remove bool) (domain.Task, error) {
	action := "apply_gateway_route"
	if remove {
		action = "delete_gateway_route"
	}
	task := newTask(action, "gateway_route", id, "", nil)
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		route := gatewayRouteByID(*state, serverID, id)
		if route == nil {
			return errors.New("ROUTE_NOT_FOUND")
		}
		if active := activeGatewayRouteTask(*state, id); active != nil {
			return &TaskAlreadyActiveError{ActiveTaskID: active.ID}
		}
		task.TargetName = route.Name
		task.Payload = domain.Object{"assetApplicationId": route.ApplicationID, "serverId": serverID, "domainIds": route.ReferencedDomains(), "draftRevision": routeRevision(route.GatewayRouteInput)}
		if !remove || route.Applied.Revision != "" || route.Pending.Revision != "" {
			instance, err := readyGatewayInstance(*state, serverID)
			if err != nil {
				return err
			}
			task.Payload["instanceId"], task.Payload["grantRevision"] = instance["id"], pluginGrantRevision(instance)
		}
		if !remove {
			spec, err := gatewayRouteSpec(*state, *route)
			if err != nil {
				return err
			}
			task.Payload["revision"] = spec.Revision
		}
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeGatewayRoute(ctx context.Context, task domain.Task) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	serverID := stringValue(task.Payload["serverId"])
	route := gatewayRouteByID(state, serverID, task.TargetID)
	if route == nil || task.Payload["draftRevision"] != routeRevision(route.GatewayRouteInput) {
		return "", errors.New("GATEWAY_REVISION_CONFLICT")
	}
	remove := task.Action == "delete_gateway_route"
	if !remove || route.Applied.Revision != "" || route.Pending.Revision != "" {
		err = r.changeRemoteGatewayRoute(ctx, state, *route, task, remove)
	}
	// 回读成功后才释放旧引用。网络中断时保留候选修订，重试时仍可辨认此次写入。
	persistErr := r.Store.MutateState(context.WithoutCancel(ctx), func(s *domain.State) error {
		item := gatewayRouteByID(*s, serverID, task.TargetID)
		if item == nil || task.Payload["draftRevision"] != routeRevision(item.GatewayRouteInput) {
			return errors.New("GATEWAY_REVISION_CONFLICT")
		}
		item.UpdatedAt = domain.Now()
		if err != nil {
			item.Status, item.LastError = "failed", domain.LogSummary(err.Error())
		} else if remove {
			s.GatewayRoutes = slices.DeleteFunc(s.GatewayRoutes, func(entry domain.GatewayRoute) bool { return entry.ID == item.ID && entry.ServerID == serverID })
		} else {
			item.Applied, item.Pending = item.Pending, domain.GatewayRouteRevision{}
			item.Status, item.LastError = "active", ""
		}
		return nil
	})
	if persistErr != nil {
		return "", persistErr
	}
	if err != nil {
		return "", err
	}
	if remove {
		return "已移除网关入口", nil
	}
	return "已发布网关入口", nil
}

func (r *Runtime) changeRemoteGatewayRoute(ctx context.Context, state domain.State, route domain.GatewayRoute, task domain.Task, remove bool) error {
	instance, err := readyGatewayInstance(state, route.ServerID)
	if err != nil {
		return err
	}
	if pluginGrantRevision(instance) != task.Payload["grantRevision"] || instance["id"] != task.Payload["instanceId"] {
		return errors.New("GATEWAY_INSTANCE_CHANGED")
	}
	server := findObject(state.Servers, route.ServerID)
	key, ok := r.serverSSHSecretMaterial(ctx, state, server)
	if !ok {
		return errors.New("SERVER_SSH_SECRET_MATERIAL_REQUIRED")
	}
	client, err := sshClient(ctx, server, key)
	if err != nil {
		return errors.New("GATEWAY_SSH_UNAVAILABLE")
	}
	defer client.Close()
	provider, err := remoteGatewayProvider(client, server)
	if err != nil {
		return err
	}
	unlock, err := lockGatewayMutation(ctx, client)
	if err != nil {
		return err
	}
	defer unlock()
	return r.syncGatewayRoute(ctx, provider, route, task, remove)
}

func (r *Runtime) syncGatewayRoute(ctx context.Context, provider gateway.GatewayProvider, route domain.GatewayRoute, task domain.Task, remove bool) error {
	status, err := provider.Status(ctx)
	if err != nil {
		return err
	}
	owner := "gateway:" + route.ApplicationID
	current, exists := providerRoute(status, owner, route.ID)
	if exists && (current.Revision == "" || current.Revision != route.Applied.Revision && current.Revision != route.Pending.Revision) {
		return errors.New("GATEWAY_REVISION_CONFLICT")
	}
	if remove {
		if !exists {
			return nil
		}
		if _, err = provider.RemoveRoute(ctx, gateway.RouteKey{ApplicationID: owner, ID: route.ID}, current.Revision); err != nil {
			return err
		}
	} else {
		var spec gateway.RouteSpec
		err = r.Store.MutateState(ctx, func(s *domain.State) error {
			item := gatewayRouteByID(*s, route.ServerID, route.ID)
			if item == nil || task.Payload["draftRevision"] != routeRevision(item.GatewayRouteInput) {
				return errors.New("GATEWAY_REVISION_CONFLICT")
			}
			spec, err = gatewayRouteSpec(*s, *item)
			if err != nil {
				return err
			}
			if task.Payload["revision"] != spec.Revision {
				return errors.New("GATEWAY_REVISION_CONFLICT")
			}
			if exists && current.Revision == item.Pending.Revision {
				item.Applied = item.Pending
			}
			refs := make([]domain.Object, 0, len(item.DomainIDs))
			for _, id := range item.DomainIDs {
				refs = append(refs, boundRouteDomain(findObject(s.Domains, id)))
			}
			item.Pending = domain.GatewayRouteRevision{Revision: spec.Revision, DomainIDs: item.DomainIDs, Domains: refs}
			return nil
		})
		if err != nil {
			return err
		}
		spec.ExpectedRevision = current.Revision
		if _, err = provider.SyncRoute(ctx, spec); err != nil {
			return err
		}
	}
	status, err = provider.Status(ctx)
	if err != nil {
		return err
	}
	actual, exists := providerRoute(status, owner, route.ID)
	if remove && exists || !remove && (!exists || task.Payload["revision"] != actual.Revision) {
		return errors.New("GATEWAY_REVISION_CONFLICT")
	}
	return nil
}
