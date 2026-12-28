package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 一个父操作持有全部资源锁，各步骤复用其租约并持久化完成事实。
func (r *Runtime) executeTemplateInstall(ctx context.Context, task domain.Task) (string, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return "", err
	}
	if len(task.QueueResources) > 0 && !domain.TaskResourceScopeMatches(state, task) {
		return "", errors.New("TASK_RESOURCE_SCOPE_CHANGED")
	}
	plan := objectMapFromAny(task.Payload["plan"])
	if plan["applicationId"] != task.TargetID {
		return "", errors.New("APPLICATION_TEMPLATE_BINDING_INVALID")
	}
	if err := validateTemplateResume(state, task, plan); err != nil {
		return "恢复目标已变化，请重新核对原安装操作", err
	}
	for _, step := range objectSlice(plan["plugins"]) {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		current, err := r.Store.LoadState(ctx)
		if err != nil {
			return "", err
		}
		if err = validateTemplateTargets(current, task, plan); err != nil {
			return "安装目标已变化，请重新核对安装预览", err
		}
		ready, err := validateTemplatePluginStep(current, step)
		if err != nil {
			return "插件实例已变化，请重新核对安装预览", err
		}
		if ready {
			continue
		}
		if step["status"] == "reuse" {
			return "", errors.New("APPLICATION_TEMPLATE_INSTANCE_NOT_READY")
		}
		child := task
		child.Action, child.TargetKind, child.TargetID = "install_plugin", "server", stringValue(step["serverId"])
		child.Payload = cloneObject(step)
		child.Payload["packageId"] = stringValue(objectMapFromAny(step["packageSnapshot"])["id"])
		if previous := stringValue(plan["resumeOperationId"]); previous != "" {
			child.Payload["retryInstallOperationId"] = previous
		}
		if _, err := r.executePluginTask(ctx, child); err != nil {
			return "插件安装失败，已完成步骤保留", err
		}
		r.appendRuntimeMessage(task, "template", "plugins", "info", "插件已安装并完成核验")
	}
	for _, step := range objectSlice(plan["plugins"]) {
		if stringValue(step["action"]) != "" {
			return r.executeTemplateProvider(ctx, task, plan, step)
		}
	}
	var release domain.Object
	err = r.Store.MutateState(ctx, func(state *domain.State) error {
		stored := findTask(state.Tasks, task.ID)
		if stored == nil {
			return errors.New("TASK_NOT_FOUND")
		}
		current := objectMapFromAny(stored.Payload["plan"])
		if stored.TargetKind != task.TargetKind || stored.TargetID != task.TargetID || stored.Action != task.Action || routeRevision(current) != routeRevision(plan) {
			return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
		}
		if err := validateTemplateResume(*state, task, current); err != nil {
			return err
		}
		if err := validateTemplateTargets(*state, task, current); err != nil {
			return err
		}
		id := stringValue(current["deploymentId"])
		// 排队期间其他操作可能已占用名称，创建和重验必须在同一事务内。
		for _, existing := range state.Applications {
			if existing["id"] != id && existing["parentApplicationId"] == task.TargetID && existing["deploymentName"] == current["name"] {
				return errors.New("DEPLOYMENT_NAME_CONFLICT")
			}
		}
		app := findObject(state.Applications, id)
		if app == nil {
			asset := findObject(state.ApplicationAssets, task.TargetID)
			if asset == nil {
				return errors.New("APPLICATION_NOT_FOUND")
			}
			now := domain.Now()
			app = normalizeCreatedObject("applications", domain.Object{"id": id, "deploymentId": id, "parentApplicationId": task.TargetID, "name": asset["name"], "deploymentName": current["name"], "projectId": asset["projectId"], "createdAt": now, "updatedAt": now, "templateInstallOperationId": task.ID}, state)
			if err := createTemplateDraft(state, app, objectMapFromAny(current["config"])); err != nil {
				return err
			}
			app["templateInstallConfigRevision"] = routeRevision(findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", id))
			state.Applications = append(state.Applications, app)
		} else if app["parentApplicationId"] != task.TargetID || app["deploymentName"] != current["name"] {
			return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
		}
		if app["templateInstallConfigRevision"] != routeRevision(findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", id)) {
			return errors.New("APPLICATION_TEMPLATE_PREVIEW_CHANGED")
		}
		release = findObject(state.ReleasePlans, stringValue(current["releasePlanId"]))
		if release == nil {
			if stringValue(current["releasePlanId"]) != "" {
				return errors.New("RELEASE_PLAN_NOT_FOUND")
			}
			var err error
			release, err = newApplicationReleasePlan(state, id, nil)
			if err != nil {
				return err
			}
			current["releasePlanId"] = release["id"]
		}
		if err := claimTemplateRelease(state, task, current, app, release); err != nil {
			return err
		}
		stored.Payload["releasePlanId"] = release["id"]
		return nil
	})
	if err != nil {
		return "创建部署计划失败，已安装插件保留", err
	}
	if release["status"] == "succeeded" {
		return "原部署已完成，已恢复安装结果，没有重复创建服务", nil
	}
	child := task
	child.TargetKind, child.TargetID = "application", stringValue(release["applicationId"])
	child.Payload = domain.Object{"applicationId": child.TargetID, "releasePlanId": release["id"], "projectId": release["projectId"]}
	// 父操作已校验并持有更大的资源集合，子执行器不重新解释父锁的形状。
	child.QueueResources = nil
	if isContainerSource(objectMapFromAny(objectMapFromAny(release["buildSnapshot"])["sourceSnapshot"])) {
		child.Action = string(domain.TaskActionDeployApplication)
		return r.executeContainerRelease(ctx, child)
	}
	child.Action = string(domain.TaskActionRequestJenkinsRelease)
	return r.executeRequestJenkinsRelease(ctx, child)
}
