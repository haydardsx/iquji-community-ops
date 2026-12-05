package application

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 遗留适配器只撤销接管前的入口；校验绑定和修订后留存备份，不删除证书材料。
func removeLegacyJenkinsGateway(ctx context.Context, j *jenkinsAccessRemote) error {
	file, _, _ := deploymentRoutePaths(j.route.Route)
	raw, err := inventoryCommand(ctx, j.gateway, "if [ -L "+shellQuote(file)+" ]; then exit 1; elif [ -f "+shellQuote(file)+" ]; then cat "+shellQuote(file)+"; fi; printf '\\n__IQUOPS_OK__'", 512<<10)
	if err != nil || raw == "" {
		return err
	}
	if !ownsJenkinsLegacy(raw, j.route) {
		return errors.New("DEPLOYMENT_ROUTE_CONFLICT")
	}
	if err := retireGatewayLegacy(ctx, j.gateway, j.route); err != nil {
		return err
	}
	_, err = verifyRouteAccess(ctx, j.gateway, j.route, true)
	return err
}

func ownsJenkinsLegacy(raw string, route RouteRuntimeInput) bool {
	var doc struct {
		HTTP struct{ Middlewares map[string]domain.Object }
	}
	if json.Unmarshal([]byte(raw), &doc) != nil {
		return false
	}
	mark := deploymentRouteMarker(route.Route)
	headers := objectMapFromAny(objectMapFromAny(doc.HTTP.Middlewares["iquops-"+mark]["headers"])["customResponseHeaders"])
	return stringValue(headers["X-IQuOps-Route"]) == mark+":"+route.Revision
}
