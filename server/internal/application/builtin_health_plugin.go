package application

import (
	"errors"
	"path"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func healthPluginConfiguration(args []string, in PluginExecutionInput) ([]string, domain.Object, error) {
	socket := tinySLBSocket(in.Server)
	if len(in.Config) > 0 || !path.IsAbs(socket) || path.Clean(socket) != socket || strings.ContainsAny(socket, "\r\n\x00,") {
		return nil, nil, errors.New("HEALTH_GATEWAY_REQUIRED")
	}
	args = append(args, "--mount", "type=bind,source="+path.Dir(socket)+",target=/run/iquops-gateway,readonly", "--env", "IQUOPS_HEALTH_GATEWAY_SOCKET=/run/iquops-gateway/"+path.Base(socket))
	return args, domain.Object{}, nil
}
