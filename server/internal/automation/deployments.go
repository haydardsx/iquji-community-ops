package automation

import (
	"context"
	"encoding/json"

	"github.com/haydardsx/iquji-community-ops/server/internal/application"
)

// 先以预览中的应用资产核验权限，再打开确认窗口。关联权限撤销时一并作废票据。
func (s *Service) authorizeAdoption(ctx context.Context, client Client, call Call) (context.Context, application.AdoptDeploymentInput, error) {
	a := call.Args
	raw, _ := json.Marshal(a)
	ctx = application.WithTaskRequest(ctx, "mcp-"+client.ID+"-"+tokenHash(a["requestKey"]), tokenHash(call.Name+string(raw)))
	input := application.AdoptDeploymentInput{
		PreviewID: a["previewId"], ApplicationID: a["application"], Revision: a["revision"],
		ProjectID: a["projectId"], ProjectName: a["projectName"], ApplicationName: a["applicationName"],
	}
	owner, err := s.runtime.DeploymentAdoptionAsset(ctx, a["target"], input)
	if err != nil {
		return ctx, input, err
	}
	input.ExpectedAssetID = owner
	err = s.authorizeRelated(ctx, client, []Call{
		{Name: "plugin_asset_read", Args: map[string]string{"target": "project:" + input.ProjectID}},
		{Name: "plugin_asset_read", Args: map[string]string{"target": "application:" + owner}},
	})
	return ctx, input, err
}

func isDeploymentCommand(name string) bool {
	switch name {
	case "application_runtime", "container_logs", "application_log_configure", "application_logs",
		"application_release", "application_restart", "application_generations",
		"application_generation_cleanup", "application_generation_recover":
		return true
	}
	return false
}

// 旧应用身份只允许解析唯一部署；解析不继承应用授权，部署仍须明确获准。
func (s *Service) deploymentTarget(ctx context.Context, client Client, call Call) (string, error) {
	target, err := s.runtime.ResolveDeployment(ctx, call.Args["target"], "")
	if err != nil {
		return "", err
	}
	if target != call.Args["target"] {
		if err := s.authorizeRelated(ctx, client, []Call{{Name: call.Name, Args: map[string]string{"target": target}}}); err != nil {
			return "", err
		}
	}
	return target, nil
}
