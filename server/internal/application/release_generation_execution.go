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
		baseline := activeGenerationConfig(app, runtimeLocationConfig(app, findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(plan["applicationId"]))))
		if expected := stringValue(plan["runtimeTargetRevision"]); expected != "" {
			if applicationOperationTargetRevision(app, baseline) != expected {
				return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
			}
		} else if len(objectMapFromAny(generations["current"])) > 0 {
			// 旧计划缺少基线，不能证明代际切换后仍指向原确认服务。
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
	if len(generation) == 0 {
		return nil
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return err
	}
	app := findObject(state.Applications, stringValue(plan["applicationId"]))
	generations := objectMapFromAny(app["deploymentGenerations"])
	if objectMapFromAny(generations["current"])["id"] == plan["id"] {
		return r.verifyCurrentGeneration(ctx, state, plan)
	}
	if objectMapFromAny(generations["pending"])["id"] != plan["id"] {
		return errors.New("APPLICATION_GENERATION_STATE_CHANGED")
	}
	if err := r.Store.MutateState(ctx, func(st *domain.State) error {
		saved := findObject(st.ReleasePlans, stringValue(plan["id"]))
		if saved == nil {
			return errors.New("RELEASE_PLAN_NOT_FOUND")
		}
		objectMapFromAny(saved["generation"])["phase"] = "switching"
		objectMapFromAny(objectMapFromAny(findObject(st.Applications, stringValue(plan["applicationId"]))["deploymentGenerations"])["pending"])["phase"] = "switching"
		return nil
	}); err != nil {
		return err
	}
	r.appendRuntimeMessage(task, "application", "gateway", "info", "正在核验新代就绪状态并原子切换应用全部路由")
	applied, err := r.syncGenerationRoutes(ctx, state, plan, objectSlice(generation["services"]), task)
	if err != nil {
		return r.reconcileGenerationFailure(ctx, plan, err)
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
		previous := cloneObject(objectMapFromAny(generations["current"]))
		if len(previous) == 0 {
			previous = domain.Object{"id": "adopted", "services": generation["previousServices"]}
		}
		previous["phase"], previous["cleanupRequired"] = "retained", true
		previous["summary"] = "已停止接收新请求；清理可能中断尚未结束的连接"
		generations["previous"] = previous
		generations["current"] = domain.Object{"id": plan["id"], "services": generation["services"], "phase": "active", "routeRevisions": applied, "activatedAt": domain.Now()}
		delete(generations, "pending")
		objectMapFromAny(saved["generation"])["phase"] = "switched"
		for id, snapshot := range applied {
			route := findObject(st.Routes, id)
			if route == nil || route["applicationId"] != plan["applicationId"] {
				return errors.New("APPLICATION_GENERATION_ROUTE_CHANGED")
			}
			route["lastApplied"], route["status"], route["updatedAt"] = snapshot, "active", domain.Now()
			delete(route, "pendingRemote")
		}
		return nil
	})
}
