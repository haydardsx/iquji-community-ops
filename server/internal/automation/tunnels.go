package automation

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Service) tunnelBusiness(ctx context.Context, client Client, call Call) (any, error) {
	var input domain.FrpTunnelInput
	decoder := json.NewDecoder(strings.NewReader(call.Args["input"]))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
	}
	if input.ServerID != "" && input.ServerID != call.Args["target"] {
		return nil, errors.New("AUTOMATION_TARGET_INVALID")
	}
	input.ServerID = call.Args["target"]
	if input.GatewayServerID != "" && input.GatewayServerID != input.ServerID {
		for _, mapping := range input.Mappings {
			if mapping.PublicDomain != "" {
				if err := s.authorizeRelated(ctx, client, []Call{{Name: call.Name, Args: map[string]string{"target": input.GatewayServerID}}}); err != nil {
					return nil, err
				}
				break
			}
		}
	}
	if input.PrepareFrps {
		if err := s.authorizeRelated(ctx, client, []Call{{Name: "plugin_install", Args: map[string]string{"target": input.ServerID}}}); err != nil {
			return nil, err
		}
	}
	if call.Name == "tunnel_preview" {
		return s.runtime.PreviewFrpTunnel(ctx, input)
	}
	raw, _ := json.Marshal(call.Args)
	ctx = application.WithTaskRequest(ctx, "mcp-"+client.ID+"-"+tokenHash(call.Args["requestKey"]), tokenHash(call.Name+string(raw)))
	result, err := s.runtime.CreateFrpTunnel(ctx, input)
	if err != nil {
		return nil, err
	}
	task, ok := result["task"].(domain.Object)
	if !ok {
		task = domain.ObjectFromAny(result["task"])
	}
	id := domain.StringValue(task["id"])
	if id == "" {
		return nil, errors.New("TASK_NOT_FOUND")
	}
	if _, err = s.runtime.ConfirmTask(ctx, id); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, id)
}
