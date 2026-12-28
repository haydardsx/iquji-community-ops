package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 在创建远端服务前记录确定的服务名，重启后复用同一代，不删除仍有连接的旧代。
func (r *Runtime) beginGeneration(ctx context.Context, plan domain.Object) error {
	generation := objectMapFromAny(plan["generation"])
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	app := findObject(state.Applications, stringValue(plan["applicationId"]))
	if app == nil {
		return errors.New("APPLICATION_NOT_FOUND")
	}
	generations := objectMapFromAny(app["deploymentGenerations"])
	if len(generation) > 0 && objectMapFromAny(generations["current"])["id"] == plan["id"] {
		return nil
	}
	if len(objectMapFromAny(generations["previous"])) > 0 {
		return errors.New("APPLICATION_GENERATION_CLEANUP_REQUIRED")
	}
	if pending := objectMapFromAny(generations["pending"]); len(pending) > 0 {
		if len(generation) == 0 || pending["id"] != plan["id"] {
			return errors.New("APPLICATION_GENERATION_PENDING")
		}
		return nil
	}
	// 维护发布也必须先核验代际阻断，不能用先前排队的计划修改保留旧代。
	if len(generation) == 0 {
		baseline := activeGenerationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(plan["applicationId"])))
		if applicationOperationTargetRevision(app, baseline) != stringValue(plan["runtimeTargetRevision"]) {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		return nil
	}
	if err := r.generationRemotePreflight(ctx, state, plan); err != nil {
		return err
	}
	return r.Store.MutateState(ctx, func(state *domain.State) error {
		app := findObject(state.Applications, stringValue(plan["applicationId"]))
		if app == nil {
			return errors.New("APPLICATION_NOT_FOUND")
		}
		generations := cloneObject(objectMapFromAny(app["deploymentGenerations"]))
		if generations == nil {
			generations = domain.Object{}
		}
		if current := objectMapFromAny(generations["current"]); current["id"] == plan["id"] {
			return nil
		}
		if len(objectMapFromAny(generations["previous"])) > 0 {
			return errors.New("APPLICATION_GENERATION_CLEANUP_REQUIRED")
		}
		if pending := objectMapFromAny(generations["pending"]); len(pending) > 0 && pending["id"] != plan["id"] {
			return errors.New("APPLICATION_GENERATION_PENDING")
		}
		generations["pending"] = cloneObject(generation)
		if saved := findObject(state.ReleasePlans, stringValue(plan["id"])); saved != nil {
			saved["generation"] = cloneObject(generation)
		}
		app["deploymentGenerations"] = generations
		return nil
	})
}

func (r *Runtime) completeGeneration(ctx context.Context, task domain.Task, plan domain.Object) error {
	generation := objectMapFromAny(plan["generation"])
	if len(generation) == 0 && len(objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["readiness"])) == 0 {
		return nil
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	app := findObject(state.Applications, stringValue(plan["applicationId"]))
	generations := objectMapFromAny(app["deploymentGenerations"])
	if len(generation) == 0 {
		return r.verifyGeneration(ctx, state, plan)
	}
	current := objectMapFromAny(generations["current"])["id"] == plan["id"]
	if !current {
		if err := r.Store.MutateState(ctx, func(st *domain.State) error {
			saved := findObject(st.ReleasePlans, stringValue(plan["id"]))
			app := findObject(st.Applications, stringValue(plan["applicationId"]))
			pending := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["pending"])
			if saved == nil || pending["id"] != plan["id"] || routeRevision(pending["services"]) != routeRevision(generation["services"]) {
				return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
			}
			objectMapFromAny(saved["generation"])["phase"], pending["phase"] = "checking", "checking"
			return nil
		}); err != nil {
			return err
		}
	}
	r.appendRuntimeMessage(task, "application", "deploy", "info", "正在逐个核验新版本副本的 HTTP 就绪状态")
	if err := r.verifyGeneration(ctx, state, plan); err != nil {
		return err
	}
	if current {
		return nil
	}
	return r.Store.MutateState(ctx, func(st *domain.State) error {
		saved := findObject(st.ReleasePlans, stringValue(plan["id"]))
		app := findObject(st.Applications, stringValue(plan["applicationId"]))
		if saved == nil || app == nil {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		generations := objectMapFromAny(app["deploymentGenerations"])
		if objectMapFromAny(generations["current"])["id"] == plan["id"] {
			return nil
		}
		if objectMapFromAny(generations["pending"])["id"] != plan["id"] {
			return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
		}
		if len(objectSlice(generation["previousServices"])) > 0 {
			previous := cloneObject(objectMapFromAny(generations["current"]))
			if len(previous) == 0 {
				previous = domain.Object{"id": "adopted"}
			}
			previous["services"] = generation["previousServices"]
			previous["phase"], previous["cleanupRequired"] = "retained", true
			previous["summary"] = "旧版本仍在运行，清理前请确认访问方已改用新版本"
			generations["previous"] = previous
		}
		generations["current"] = domain.Object{"id": plan["id"], "services": generation["services"], "phase": "active", "activatedAt": domain.Now()}
		delete(generations, "pending")
		objectMapFromAny(saved["generation"])["phase"] = "ready"
		return nil
	})
}
