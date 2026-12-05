package application

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func (r *Runtime) freezeGenerationRoutes(ctx context.Context, plan, frozen domain.Object, snapshots map[string]domain.Object) error {
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		saved := findObject(state.ReleasePlans, stringValue(plan["id"]))
		if saved == nil {
			return errors.New("RELEASE_PLAN_NOT_FOUND")
		}
		generation := objectMapFromAny(saved["generation"])
		if len(objectMapFromAny(generation["routeBatch"])) > 0 {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		generation["routeBatch"] = frozen
		generation["routeSnapshots"] = snapshots
		pending := objectMapFromAny(objectMapFromAny(findObject(state.Applications, stringValue(plan["applicationId"]))["deploymentGenerations"])["pending"])
		if pending["id"] != plan["id"] {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		pending["routeRevision"] = frozen["revision"]
		pending["previousRouteRevision"] = frozen["expectedRevision"]
		return nil
	})
}
func (r *Runtime) resumeGenerationRoutes(ctx context.Context, state domain.State, plan domain.Object, client *ssh.Client, provider gateway.GatewayProvider, current gateway.Status, frozen domain.Object) (map[string]domain.Object, error) {
	raw, _ := json.Marshal(frozen)
	var batch gateway.RouteBatch
	if json.Unmarshal(raw, &batch) != nil || batch.ApplicationID != stringValue(plan["applicationId"]) || batch.Revision != stringValue(plan["id"]) {
		return nil, errors.New("APPLICATION_GENERATION_STATE_INVALID")
	}
	revision := current.Applications[batch.ApplicationID].Revision
	if revision != batch.Revision && revision != batch.ExpectedRevision {
		return nil, errors.New("GATEWAY_REVISION_CONFLICT")
	}
	saved := findObject(state.ReleasePlans, stringValue(plan["id"]))
	raw, _ = json.Marshal(objectMapFromAny(saved["generation"])["routeSnapshots"])
	snapshots := map[string]domain.Object{}
	if json.Unmarshal(raw, &snapshots) != nil || len(snapshots) != len(batch.Routes) {
		return nil, errors.New("APPLICATION_GENERATION_STATE_INVALID")
	}
	releases := []func(){}
	defer func() {
		for i := len(releases) - 1; i >= 0; i-- {
			releases[i]()
		}
	}()
	adopted := []RouteRuntimeInput{}
	for id, snapshot := range snapshots {
		route := findObject(state.Routes, id)
		if route == nil || route["applicationId"] != plan["applicationId"] {
			return nil, errors.New("APPLICATION_GENERATION_ROUTE_CHANGED")
		}
		input := RouteRuntimeInput{Route: route, ApplicationID: batch.ApplicationID, Gateway: findObject(state.Servers, stringValue(plan["gatewayServerId"])), Revision: stringValue(snapshot["revision"])}
		release, err := lockDeploymentRoute(ctx, client, input)
		if err != nil {
			return nil, err
		}
		releases = append(releases, release)
		_, exists := providerRoute(current, batch.ApplicationID, id)
		legacy, err := prepareGatewayAdoption(ctx, client, input, exists)
		if err != nil {
			return nil, err
		}
		if legacy {
			adopted = append(adopted, input)
		}
	}
	// 始终提交冻结声明；daemon 的幂等分支不会重新创建服务或重新等待既有目标。
	if _, err := provider.SyncRoutes(ctx, batch); err != nil {
		return nil, err
	}
	for _, input := range adopted {
		if err := retireGatewayLegacy(ctx, client, input); err != nil {
			return nil, err
		}
	}
	return snapshots, nil
}

// 只有远端仍提供旧修订且回滚没有失败，才允许清理未切流候选。
func (r *Runtime) reconcileGenerationFailure(ctx context.Context, plan domain.Object, cause error) error {
	recovery, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
	defer cancel()
	state, err := r.Store.LoadState(recovery)
	if err != nil {
		return errors.Join(cause, errors.New("APPLICATION_GENERATION_RECOVERY_REQUIRED"))
	}
	saved := findObject(state.ReleasePlans, stringValue(plan["id"]))
	frozen := objectMapFromAny(objectMapFromAny(saved["generation"])["routeBatch"])
	safe := len(frozen) == 0
	if !safe {
		server := findObject(state.Servers, stringValue(plan["gatewayServerId"]))
		secret, ok := r.serverSSHSecretMaterial(recovery, state, server)
		if ok {
			client, e := sshClient(recovery, server, secret)
			if e == nil {
				defer client.Close()
				p, e := remoteGatewayProvider(client, server)
				if e == nil {
					status, e := p.Status(recovery)
					safe = e == nil && status.Applications[stringValue(plan["applicationId"])].Revision == stringValue(frozen["expectedRevision"]) && !strings.Contains(status.LastError, "ROLLBACK_FAILED")
				}
			}
		}
	}
	if !safe {
		return errors.Join(cause, errors.New("APPLICATION_GENERATION_RECOVERY_REQUIRED"))
	}
	err = r.Store.MutateState(recovery, func(st *domain.State) error {
		saved := findObject(st.ReleasePlans, stringValue(plan["id"]))
		pending := objectMapFromAny(objectMapFromAny(findObject(st.Applications, stringValue(plan["applicationId"]))["deploymentGenerations"])["pending"])
		if saved == nil || pending["id"] != plan["id"] {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		objectMapFromAny(saved["generation"])["phase"] = "preparing"
		pending["phase"] = "preparing"
		return nil
	})
	return errors.Join(cause, err)
}
