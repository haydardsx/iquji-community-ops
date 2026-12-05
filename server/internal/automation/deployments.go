package automation

import "context"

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
