package automation

import (
	"context"
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
)

func (s *Service) monitoringRebindBusiness(ctx context.Context, call Call) (any, error) {
	a := call.Args
	if call.Name == "monitoring_agent_rebind_preview" {
		return s.runtime.PreviewMonitoringAgentRebind(ctx, a["target"], a["sourceAgentId"])
	}
	task, err := s.runtime.RequestMonitoringAgentRebind(ctx, a["target"], application.MonitoringAgentRebindInput{SourceAgentID: a["sourceAgentId"], Revision: a["revision"], RequestKey: a["requestKey"], RecoveryOperationID: a["recoveryOperationId"]})
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
