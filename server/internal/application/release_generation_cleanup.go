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
		config := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", appID)
		if err := deploymentPluginGuard(*state, config); err != nil {
			return err
		}
		task = newTask(releaseGenerationCleanup, "application", appID, stringValue(app["name"]), domain.Object{
			"applicationId": appID, "projectId": app["projectId"], "generationId": generationID,
			"generationRevision": routeRevision(generation), "deploymentManagerServerId": config["deploymentManagerServerId"],
			"warning": "请先确认访问方已改用其他服务。清理将删除所选版本并中断现有连接",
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
	config := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", task.TargetID)
	if err := deploymentPluginGuard(state, config); err != nil {
		return "", err
	}
	peer, err := r.containerPeer(ctx, state, stringValue(task.Payload["deploymentManagerServerId"]))
	if err != nil {
		return "", err
	}
	defer peer.client.Close()
	if err := cleanupGenerationResources(ctx, peer, configuredRuntimeKind(config) == runtimeKindDocker, task.TargetID, generation); err != nil {
		return "", err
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
	return "已清理所选版本，原有连接可能已中断", err
}
