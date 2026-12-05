package automation

import (
	"context"
	"encoding/json"
	"github.com/haydardsx/iquji-community-ops/server/internal/application"
)

func (s *Service) certificateHandoverBusiness(ctx context.Context, c Client, call Call) (any, error) {
	a := call.Args
	if call.Name == "certificate_handover_preview" {
		return s.runtime.CertificateHandoverPreview(ctx, a["target"], a["pluginInstanceId"])
	}
	raw, _ := json.Marshal(a)
	ctx = application.WithTaskRequest(ctx, "mcp-"+c.ID+"-"+tokenHash(a["requestKey"]), tokenHash(call.Name+string(raw)))
	task, err := s.runtime.RequestCertificateHandover(ctx, a["target"], application.CertificateHandoverInput{PluginInstanceID: a["pluginInstanceId"], Revision: a["revision"]})
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
