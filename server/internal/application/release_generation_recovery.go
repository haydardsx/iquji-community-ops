package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const releaseGenerationRecover = "recover_application_generation"

// 恢复只引用原发布快照，不依据修改后的草稿重新创建一代服务。
func (r *Runtime) CreateGenerationRecovery(ctx context.Context, appID, generationID string) (domain.Task, error) {
	var task domain.Task
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		app := findObject(state.Applications, appID)
		plan := findObject(state.ReleasePlans, generationID)
		generations := objectMapFromAny(app["deploymentGenerations"])
		pending := objectMapFromAny(generations["pending"])
		current := objectMapFromAny(generations["current"])
		// 切流落库与制品终态落库之间中断时，也必须能恢复当前代的原运行。
		switched := current["id"] == generationID && objectMapFromAny(plan["generation"])["phase"] == "switched" && plan["status"] != "succeeded"
		if app == nil || plan == nil || plan["applicationId"] != appID || (pending["id"] != generationID && !switched) {
			return errors.New("APPLICATION_GENERATION_NOT_FOUND")
		}
		if err := deploymentPluginGuard(*state, releasePlanRuntimeConfig(plan)); err != nil {
			return err
		}
		for _, existing := range state.Tasks {
			if existing.Payload["releasePlanId"] == generationID && domain.IsTaskActive(existing.Status) {
				return errors.New("APPLICATION_GENERATION_OPERATION_ACTIVE")
			}
		}
		task = newTask(releaseGenerationRecover, "application", appID, stringValue(app["name"]), domain.Object{"applicationId": appID, "projectId": app["projectId"], "releasePlanId": generationID})
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeGenerationRecovery(ctx context.Context, task domain.Task) (string, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	plan := findObject(state.ReleasePlans, stringValue(task.Payload["releasePlanId"]))
	if plan == nil || plan["applicationId"] != task.TargetID {
		return "", errors.New("RELEASE_PLAN_NOT_FOUND")
	}
	if err := deploymentPluginGuard(state, releasePlanRuntimeConfig(plan)); err != nil {
		return "", err
	}
	if len(task.QueueResources) > 0 && !domain.TaskResourceScopeMatches(state, task) {
		return "", errors.New("TASK_RESOURCE_SCOPE_CHANGED")
	}
	gen := objectMapFromAny(plan["generation"])
	if len(gen) == 0 {
		return "", errors.New("APPLICATION_GENERATION_NOT_FOUND")
	}
	if isContainerSource(objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["sourceSnapshot"])) && gen["phase"] == "preparing" {
		return r.executeContainerRelease(ctx, task)
	}
	// Git 恢复始终回读原 broker，保留制品和输出事实，不重新触发作业。
	if !isContainerSource(objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["sourceSnapshot"])) {
		run := findObject(state.JenkinsReleaseRuns, stringValue(plan["jenkinsRunId"]))
		if run == nil {
			return "", errors.New("APPLICATION_GENERATION_DELIVERY_INCOMPLETE")
		}
		tunnel, err := r.openReleaseTunnel(ctx, state, plan)
		if err != nil {
			return "", err
		}
		defer tunnel.Close()
		facts, err := tunnel.Status(ctx, stringValue(run["id"]))
		if err != nil {
			return "", err
		}
		if facts["runId"] != run["id"] || facts["status"] != "succeeded" || stringValue(facts["commitSha"]) == "" {
			return "", errors.New("APPLICATION_GENERATION_DELIVERY_INCOMPLETE")
		}
		if err := r.recordJenkinsRunFacts(ctx, stringValue(run["id"]), facts); err != nil {
			return "", err
		}
		if err := r.completeGeneration(ctx, task, plan); err != nil {
			return "", err
		}
		// 原运行可能因 Worker 中断被记为失败；只有远端成功且切流回读通过才能恢复。
		if err := r.Store.MutateState(ctx, func(st *domain.State) error {
			p := findObject(st.ReleasePlans, stringValue(plan["id"]))
			j := findObject(st.JenkinsReleaseRuns, stringValue(run["id"]))
			if p == nil || j == nil || objectMapFromAny(p["generation"])["phase"] != "switched" {
				return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
			}
			if j["status"] != "succeeded" {
				j["status"], p["status"] = "triggered", "jenkins_triggered"
			}
			return nil
		}); err != nil {
			return "", err
		}
		_, err = r.finalizeJenkinsFromBroker(ctx, stringValue(run["id"]), facts)
		return "已核验原构建制品并恢复发布代际；旧服务保留至显式清理", err
	}
	if err := r.completeGeneration(ctx, task, plan); err != nil {
		return "", err
	}
	err = r.finalizeContainerRelease(ctx, task.TargetID, stringValue(plan["id"]))
	return "已核验并恢复原发布代际；旧服务保留至显式清理", err
}
