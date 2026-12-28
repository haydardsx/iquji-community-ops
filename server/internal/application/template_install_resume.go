package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 显式恢复只接受同一失败操作的冻结声明，不能借用其他部署或仍执行的操作。
func validateTemplateResume(state domain.State, task domain.Task, plan domain.Object) error {
	if task.Action != templateInstallAction || task.TargetKind != "application_asset" || plan["applicationId"] != task.TargetID || stringValue(plan["deploymentId"]) == "" {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	previousID := stringValue(plan["resumeOperationId"])
	if previousID == "" {
		return nil
	}
	previous := findTask(state.Tasks, previousID)
	if previous == nil || previous.ID == task.ID || previous.Action != templateInstallAction || previous.TargetKind != "application_asset" || previous.TargetID != task.TargetID || previous.Status != "failed" {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	old := objectMapFromAny(previous.Payload["plan"])
	for _, key := range []string{"applicationId", "projectId", "deploymentId", "name", "config", "template", "servers"} {
		if routeRevision(old[key]) != routeRevision(plan[key]) {
			return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
		}
	}
	if oldID := stringValue(old["releasePlanId"]); oldID != "" && plan["releasePlanId"] != oldID {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	if templatePluginPlanRevision(old["plugins"]) != templatePluginPlanRevision(plan["plugins"]) {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	return nil
}

// 父操作、发布快照和 Jenkins 运行在同一状态事务中转移，远端 runId 和令牌保持不变。
func claimTemplateRelease(state *domain.State, task domain.Task, plan, app, release domain.Object) error {
	if release["applicationId"] != app["id"] || app["id"] != plan["deploymentId"] || release["projectId"] != app["projectId"] || app["parentApplicationId"] != task.TargetID {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	owner := stringValue(release["operationRunId"])
	previous := stringValue(plan["resumeOperationId"])
	validOwner := func(id string) bool { return id == task.ID || previous != "" && id == previous }
	if !validOwner(stringValue(app["templateInstallOperationId"])) || owner != "" && !validOwner(owner) {
		return errors.New("APPLICATION_TEMPLATE_RESUME_INVALID")
	}
	var run domain.Object
	for _, candidate := range state.JenkinsReleaseRuns {
		if candidate["releasePlanId"] != release["id"] {
			continue
		}
		if run != nil || candidate["id"] != release["jenkinsRunId"] || candidate["applicationId"] != app["id"] || !validOwner(firstNonEmptyString(stringValue(candidate["operationRunId"]), stringValue(candidate["taskId"]))) {
			return errors.New("JENKINS_RUN_STATE_INVALID")
		}
		if legacy := stringValue(candidate["taskId"]); legacy != "" && !validOwner(legacy) {
			return errors.New("JENKINS_RUN_STATE_INVALID")
		}
		run = candidate
	}
	if stringValue(release["jenkinsRunId"]) != "" && run == nil {
		return errors.New("JENKINS_RUN_STATE_INVALID")
	}
	if run != nil && jenkinsRunTerminal(run) && run["status"] != "succeeded" {
		return errors.New("APPLICATION_TEMPLATE_RELEASE_RECOVERY_REQUIRED")
	}
	if run != nil && (run["status"] == "succeeded") != (release["status"] == "succeeded") {
		return errors.New("JENKINS_RUN_STATE_INVALID")
	}
	if owner != "" && owner != task.ID {
		release["previousOperationRunId"] = owner
	}
	release["operationRunId"] = task.ID
	if run != nil {
		prior := firstNonEmptyString(stringValue(run["operationRunId"]), stringValue(run["taskId"]))
		if prior != task.ID {
			run["previousOperationRunId"] = prior
		}
		run["operationRunId"] = task.ID
		if run["taskId"] != nil {
			run["taskId"] = task.ID
		}
	}
	app["templateInstallOperationId"] = task.ID
	return nil
}
