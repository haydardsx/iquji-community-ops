package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 已排队的旧组件任务也必须阻断，不能绕过当前入口的整体生命周期。
func (r *Runtime) executeInstallTraefikGateway(context.Context, domain.Task) (string, error) {
	return "入口驱动须通过网关实例统一安装或接管", errors.New("GATEWAY_DRIVER_LIFECYCLE_REQUIRED")
}

func (r *Runtime) executeUninstallTraefikGateway(context.Context, domain.Task) (string, error) {
	return "禁止单独卸载网关入口组件", errors.New("GATEWAY_DRIVER_LIFECYCLE_REQUIRED")
}

func (r *Runtime) traefikRuntimeExecutionInput(ctx context.Context, serverID string, task domain.Task) (TraefikRuntimeExecutionInput, error) {
	base, err := r.serverRuntimeExecutionInput(ctx, serverID, task)
	if err != nil {
		return TraefikRuntimeExecutionInput{}, err
	}
	return TraefikRuntimeExecutionInput{

		CertResolver:        r.Config.TraefikCertResolver,
		Server:              base.Server,
		SSHKey:              base.SSHKey,
		Service:             r.Config.TraefikService,
		Image:               r.Config.TraefikImage,
		ImagePullCandidates: append([]string(nil), r.Config.TraefikImagePullCandidates...),
		Network:             r.Config.SwarmNetwork,
		HTTPPort:            r.Config.TraefikHTTPPort,
		HTTPSPort:           r.Config.TraefikHTTPSPort,
		AdvertiseAddr:       r.Config.SwarmAdvertiseAddr,
		LogStep:             base.LogStep,
	}, nil
}
