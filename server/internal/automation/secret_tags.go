package automation

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
)

func (s *Service) secretTagBusiness(ctx context.Context, client Client, call Call) (any, error) {
	target := call.Args["target"]
	if call.Name == "secret_tags" {
		if target != "secrets" {
			return nil, errors.New("AUTOMATION_TARGET_INVALID")
		}
		return s.runtime.SecretTags(ctx)
	}
	action := "save_secret_tag"
	if call.Name == "secret_tag_delete" {
		action = "delete_secret_tag"
	}
	if target == "secrets" && action == "save_secret_tag" {
		target = ""
	}
	raw, _ := json.Marshal(call.Args)
	ctx = application.WithTaskRequest(ctx, "mcp-"+client.ID+"-"+tokenHash(call.Args["requestKey"]), tokenHash(call.Name+string(raw)))
	task, err := s.runtime.RequestSecretTag(ctx, action, target, call.Args["name"])
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
