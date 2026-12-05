package automation

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
)

func (s *Service) certificateAccountBusiness(ctx context.Context, client Client, call Call) (any, error) {
	target := call.Args["target"]
	if call.Name == "certificate_accounts" {
		if target != "certificates" {
			return nil, errors.New("AUTOMATION_TARGET_INVALID")
		}
		return s.runtime.CertificateAccounts(ctx)
	}
	input := application.CertificateAccountInput{Name: call.Args["name"]}
	action := "delete_certificate_account"
	if call.Name == "certificate_account_save" {
		action = "save_certificate_account"
		if json.Unmarshal([]byte(call.Args["config"]), &input.Config) != nil || input.Config == nil {
			return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
		}
		if raw := call.Args["hostBindings"]; raw != "" && json.Unmarshal([]byte(raw), &input.HostBindings) != nil {
			return nil, errors.New("AUTOMATION_ARGUMENT_INVALID")
		}
		if target == "certificates" {
			target = ""
		}
	} else if target == "certificates" {
		return nil, errors.New("AUTOMATION_TARGET_INVALID")
	}
	raw, _ := json.Marshal(call.Args)
	ctx = application.WithTaskRequest(ctx, "mcp-"+client.ID+"-"+tokenHash(call.Args["requestKey"]), tokenHash(call.Name+string(raw)))
	task, err := s.runtime.RequestCertificateAccount(ctx, action, target, input)
	if err != nil {
		return nil, err
	}
	if _, err = s.runtime.ConfirmTask(ctx, task.ID); err != nil && err.Error() != "TASK_NOT_CONFIRMABLE" {
		return nil, err
	}
	return s.runtime.GetOperationRun(ctx, task.ID)
}
