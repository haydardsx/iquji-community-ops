package application

import (
	"context"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 随包制品是可用来源。移除选择按插件标识跨版本保存，不创建实例或授权。
func packageChoiceKey(pkg domain.Object) string {
	if pkg["builtin"] == true {
		return stringValue(objectMapFromAny(pkg["manifest"])["id"])
	}
	return stringValue(pkg["id"])
}
func catalogPackages(state domain.State) []domain.Object {
	return append(builtinPackages(), state.PluginPackages...)
}
func allPluginPackages(state domain.State) []domain.Object {
	active := []domain.Object{}
	for _, pkg := range catalogPackages(state) {
		if state.PluginChoices[packageChoiceKey(pkg)] == "" {
			active = append(active, pkg)
		}
	}
	return active
}
func checkPackageChange(s domain.State, task domain.Task) error {
	catalog := catalogPackages(s)
	pkg := findObject(catalog, task.TargetID)
	if pkg == nil {
		return errors.New("PLUGIN_PACKAGE_NOT_FOUND")
	}
	impact := packageImpacts(s, catalog, task.ID)[task.TargetID]
	if expected, ok := task.Payload["expectedChoice"]; ok && expected != impact.choice {
		return errors.New("PLUGIN_PACKAGE_STATE_CHANGED")
	}
	switch task.Action {
	case "enable_plugin_package":
		if impact.choice == "" {
			return errors.New("PLUGIN_PACKAGE_STATE_CHANGED")
		}
		if !impact.catalogChange {
			return nil
		}
	case "disable_plugin_package":
		if impact.choice != "" {
			return errors.New("PLUGIN_PACKAGE_STATE_CHANGED")
		}
		if impact.canDisable() {
			return nil
		}
	case "remove_plugin_package":
		if impact.choice == "removed" {
			return errors.New("PLUGIN_PACKAGE_STATE_CHANGED")
		}
		if impact.canRemove() {
			return nil
		}
	default:
		return errors.New("PLUGIN_OPERATION_UNSUPPORTED")
	}
	return errors.New("PLUGIN_PACKAGE_IN_USE")
}

func (r *Runtime) ChangePluginPackage(ctx context.Context, id, choice string) (domain.Task, error) {
	if choice != "enable" && choice != "disable" && choice != "remove" {
		return domain.Task{}, errors.New("PLUGIN_OPERATION_UNSUPPORTED")
	}
	task := newTask(choice+"_plugin_package", "plugin_package", id, id, nil)
	err := r.Store.MutateState(ctx, func(s *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *s, &task); reused || err != nil {
			return err
		}
		if err := checkPackageChange(*s, task); err != nil {
			return err
		}
		pkg := findObject(catalogPackages(*s), id)
		task.Payload["expectedChoice"] = s.PluginChoices[packageChoiceKey(pkg)]
		return enqueueTaskRequest(ctx, s, &task)
	})
	return task, err
}

func applyPackageChoice(s *domain.State, task domain.Task) error {
	if err := checkPackageChange(*s, task); err != nil {
		return err
	}
	pkg := findObject(catalogPackages(*s), task.TargetID)
	key := packageChoiceKey(pkg)
	if s.PluginChoices == nil {
		s.PluginChoices = map[string]string{}
	}
	switch strings.TrimSuffix(task.Action, "_plugin_package") {
	case "enable":
		delete(s.PluginChoices, key)
	case "disable":
		s.PluginChoices[key] = "disabled"
	case "remove":
		if pkg["builtin"] == true {
			s.PluginChoices[key] = "removed"
		} else {
			delete(s.PluginChoices, key)
			s.PluginPackages = domain.DeleteObjectByID(s.PluginPackages, task.TargetID)
		}
	default:
		return errors.New("PLUGIN_OPERATION_UNSUPPORTED")
	}
	return nil
}
