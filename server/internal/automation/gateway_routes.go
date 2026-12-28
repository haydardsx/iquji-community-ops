package automation

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Service) gatewayRouteBusiness(ctx context.Context, client Client, call Call) (any, error) {
	target, route := call.Args["target"], call.Args["route"]
	if call.Name == "gateway_routes" {
		return s.runtime.GatewayRoutes(ctx, target)
	}
	raw, _ := json.Marshal(call.Args)
	digest := tokenHash(call.Name + string(raw))
	if call.Name == "gateway_route_save" {
		var input domain.GatewayRouteInput
		decoder := json.NewDecoder(strings.NewReader(call.Args["input"]))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
			return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
		}
		// 回执与动作和输入摘要绑定，重试只会创建一个草稿。
		receiptCall := Call{Name: call.Name, Args: map[string]string{"target": digest, "requestKey": call.Args["requestKey"]}}
		path, old, err := s.receipts.reserve("gateway-"+client.ID, receiptCall)
		if err != nil {
			return nil, err
		}
		if old != nil {
			return old, nil
		}
		saved, err := s.runtime.SaveGatewayRoute(ctx, target, route, input)
		if err != nil {
			_ = os.Remove(path)
			return nil, err
		}
		data, err := json.Marshal(saved)
		if err != nil {
			return nil, err
		}
		if err = s.receipts.save(path, receipt{Target: digest, Result: data}); err != nil {
			return nil, err
		}
		return saved, nil
	}
	ctx = application.WithTaskRequest(ctx, "mcp-"+client.ID+"-"+tokenHash(call.Args["requestKey"]), digest)
	task, err := s.runtime.CreateGatewayRouteOperation(ctx, target, route, call.Name == "gateway_route_delete")
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
