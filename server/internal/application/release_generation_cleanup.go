package application

import (
	"context"
	"errors"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func generationForCleanup(app domain.Object, generationID string) (string, domain.Object, error) {
	generations := objectMapFromAny(app["deploymentGenerations"])
	for _, kind := range []string{"previous", "pending"} {
		generation := objectMapFromAny(generations[kind])
		if generation["id"] != generationID || generationID == "" {
			continue
		}
		if kind == "pending" && generation["phase"] == "switching" {
			return "", nil, errors.New("APPLICATION_GENERATION_RECOVERY_REQUIRED")
		}
		for _, service := range objectSlice(generation["services"]) {
			for _, current := range objectSlice(objectMapFromAny(generations["current"])["services"]) {
				if current["serviceName"] == service["serviceName"] {
					return "", nil, errors.New("APPLICATION_GENERATION_ACTIVE")
				}
			}
		}
		return kind, generation, nil
	}
	return "", nil, errors.New("APPLICATION_GENERATION_NOT_FOUND")
}

func (r *Runtime) CreateGenerationCleanup(ctx context.Context, appID, generationID string) (domain.Task, error) {
	var task domain.Task
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		app := findObject(state.Applications, appID)
		if app == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		_, generation, err := generationForCleanup(app, generationID)
		if err != nil {
			return err
		}
		config := runtimeLocationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", appID))
		if err := deploymentPluginGuard(*state, config); err != nil {
			return err
		}
		task = newTask(releaseGenerationCleanup, "application", appID, stringValue(app["name"]), domain.Object{
			"applicationId": appID, "projectId": app["projectId"], "generationId": generationID,
			"generationRevision": routeRevision(generation), "deploymentManagerServerId": config["deploymentManagerServerId"],
			"warning": "清理会删除旧代服务，可能中断尚未结束的慢请求和 WebSocket 连接",
		})
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeGenerationCleanup(ctx context.Context, task domain.Task) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	app := findObject(state.Applications, task.TargetID)
	if objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["lastCleanup"])["generationId"] == task.Payload["generationId"] {
		return "该代服务已完成清理", nil
	}
	kind, generation, err := generationForCleanup(app, stringValue(task.Payload["generationId"]))
	if err != nil {
		return "", err
	}
	if routeRevision(generation) != task.Payload["generationRevision"] {
		return "", errors.New("APPLICATION_GENERATION_STATE_CHANGED")
	}
	if len(task.QueueResources) > 0 && !domain.TaskResourceScopeMatches(state, task) {
		return "", errors.New("TASK_RESOURCE_SCOPE_CHANGED")
	}
	config := runtimeLocationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", task.TargetID))
	if err := deploymentPluginGuard(state, config); err != nil {
		return "", err
	}
	peer, err := r.containerPeer(ctx, state, stringValue(task.Payload["deploymentManagerServerId"]))
	if err != nil {
		return "", err
	}
	defer peer.client.Close()
	// 先核验整代归属，再逐项按不可复用的 service ID 删除；中断重试允许服务已不存在。
	ids := []string{}
	for _, service := range objectSlice(generation["services"]) {
		found, err := inspectContainerService(ctx, peer, stringValue(service["serviceName"]), task.TargetID, stringValue(service["slotKey"]))
		if err != nil {
			return "", err
		}
		if found == nil {
			continue
		}
		labels := objectMapFromAny(objectMapFromAny(found["Spec"])["Labels"])
		if generation["id"] != "adopted" && labels["iquops.release-plan"] != generation["id"] {
			return "", errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		if expected := stringValue(service["serviceId"]); expected != "" && found["ID"] != expected {
			return "", errors.New("APPLICATION_GENERATION_OWNERSHIP_MISMATCH")
		}
		id := stringValue(found["ID"])
		if !applicationResourceName.MatchString(id) {
			return "", errors.New("APPLICATION_SERVICE_ID_INVALID")
		}
		ids = append(ids, id)
	}
	releaseGateway, err := r.guardGenerationCleanup(ctx, state, app, ids)
	if err != nil {
		return "", err
	}
	defer releaseGateway()
	for _, id := range ids {
		if _, err := peer.call(ctx, "docker service rm "+shellQuote(id), nil, "APPLICATION_GENERATION_CLEANUP_FAILED"); err != nil {
			return "", err
		}
	}
	for _, id := range ids {
		if _, err := peer.call(ctx, "if docker service inspect "+shellQuote(id)+" >/dev/null 2>&1; then exit 1; else docker info >/dev/null; fi", nil, "APPLICATION_GENERATION_CLEANUP_READBACK_FAILED"); err != nil {
			return "", err
		}
	}
	err = r.Store.MutateState(ctx, func(st *domain.State) error {
		app := findObject(st.Applications, task.TargetID)
		_, current, err := generationForCleanup(app, stringValue(task.Payload["generationId"]))
		if err != nil {
			return err
		}
		if routeRevision(current) != task.Payload["generationRevision"] {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		generations := objectMapFromAny(app["deploymentGenerations"])
		delete(generations, kind)
		generations["lastCleanup"] = domain.Object{"generationId": task.Payload["generationId"], "completedAt": domain.Now(), "connectionsMayHaveBeenInterrupted": true}
		return nil
	})
	return "旧代服务已按确认清理；未完成连接可能已中断", err
}
