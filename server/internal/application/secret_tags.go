package application

import (
	"context"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) SecretTags(ctx context.Context) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	return domain.Object{"items": state.SecretTags}, err
}

func normalizeSecretTagIDs(state domain.State, value any) ([]string, error) {
	ids := uniqueStrings(objectStringSlice(value))
	if len(ids) > 32 {
		return nil, errors.New("SECRET_TAG_LIMIT")
	}
	for _, id := range ids {
		if findObject(state.SecretTags, id) == nil {
			return nil, errors.New("SECRET_TAG_NOT_FOUND")
		}
	}
	return ids, nil
}

func (r *Runtime) RequestSecretTag(ctx context.Context, action, id, name string) (domain.Task, error) {
	task := domain.Task{}
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		if action != "save_secret_tag" && action != "delete_secret_tag" {
			return errors.New("TASK_ACTION_UNSUPPORTED")
		}
		name = strings.TrimSpace(name)
		if action == "save_secret_tag" && (name == "" || len(name) > 80) {
			return errors.New("SECRET_TAG_NAME_INVALID")
		}
		creating := id == ""
		if id == "" {
			if action == "delete_secret_tag" {
				return errors.New("SECRET_TAG_NOT_FOUND")
			}
			id = domain.NewID("tag")
		}
		existing := findObject(state.SecretTags, id)
		if !creating && existing == nil {
			return errors.New("SECRET_TAG_NOT_FOUND")
		}
		task = newTask(action, "secret_tag", id, firstNonEmptyString(name, stringValue(existing["name"])), domain.Object{"name": name, "creating": creating})
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) executeSecretTag(ctx context.Context, task domain.Task) (string, error) {
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if task.Action == "delete_secret_tag" {
			state.SecretTags = domain.DeleteObjectByID(state.SecretTags, task.TargetID)
			for _, asset := range state.SecretAssets {
				ids := []string{}
				for _, id := range objectStringSlice(asset["tagIds"]) {
					if id != task.TargetID {
						ids = append(ids, id)
					}
				}
				asset["tagIds"] = ids
			}
			return nil
		}
		name := strings.TrimSpace(stringValue(task.Payload["name"]))
		if name == "" || len(name) > 80 {
			return errors.New("SECRET_TAG_NAME_INVALID")
		}
		for _, tag := range state.SecretTags {
			if tag["id"] != task.TargetID && strings.EqualFold(stringValue(tag["name"]), name) {
				return errors.New("SECRET_TAG_CONFLICT")
			}
		}
		tag := findObject(state.SecretTags, task.TargetID)
		if tag == nil {
			if task.Payload["creating"] != true {
				return errors.New("SECRET_TAG_NOT_FOUND")
			}
			tag = domain.Object{"id": task.TargetID, "createdAt": domain.Now()}
			state.SecretTags = append(state.SecretTags, tag)
		}
		tag["name"], tag["updatedAt"] = name, domain.Now()
		return nil
	})
	return "密钥标签已更新", err
}

// secretValidationKind 将通用私钥交给现有 SSH 材料校验器。
func secretValidationKind(asset domain.Object) string {
	if asset["assetType"] == "ssh_key" || asset["materialKind"] == "ssh_private_key" {
		return "ssh_key"
	}
	return stringValue(asset["assetType"])
}

// secretMaterialCompatible 依据材料格式而非用户标签校验用途，旧资产类型仅用于格式兼容。
func secretMaterialCompatible(asset domain.Object, use string) bool {
	if asset == nil {
		return false
	}
	kind := stringValue(asset["assetType"])
	if _, known := secretAssetPurposes[kind]; !known {
		return false
	}
	ssh := secretValidationKind(asset) == "ssh_key"
	if use == "ssh_key" {
		return ssh
	}
	if use == "application_secret" {
		return true
	}
	return !ssh
}
