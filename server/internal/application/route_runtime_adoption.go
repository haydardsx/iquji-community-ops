package application

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
	"golang.org/x/crypto/ssh"
)

func providerRoute(status gateway.Status, owner, id string) (gateway.RouteSpec, bool) {
	for _, route := range status.Routes {
		if route.ApplicationID == owner && route.ID == id {
			return route, true
		}
	}
	return gateway.RouteSpec{}, false
}

// 接管只读取并核对归属，原服务和证书均保持运行；新修订核验后再移走旧文件。
func prepareGatewayAdoption(ctx context.Context, client *ssh.Client, input RouteRuntimeInput, exists bool) (bool, error) {
	file, _, _ := deploymentRoutePaths(input.Route)
	raw, err := inventoryCommand(ctx, client, "if [ -L "+shellQuote(file)+" ]; then exit 1; elif [ -f "+shellQuote(file)+" ]; then cat "+shellQuote(file)+"; fi; printf '\\n__IQUOPS_OK__'", 512<<10)
	if err != nil {
		return false, err
	}
	if raw == "" {
		if exists {
			return false, nil
		}
		for _, s := range possibleRouteSnapshots(input.Route) {
			if s["gatewayServerId"] == input.Gateway["id"] && s["provider"] != "single_node" {
				return false, errors.New("DEPLOYMENT_ROUTE_CONFLICT")
			}
		}
		return false, nil
	}
	var doc struct {
		HTTP struct{ Middlewares map[string]domain.Object }
	}
	if json.Unmarshal([]byte(raw), &doc) != nil {
		return false, errors.New("DEPLOYMENT_ROUTE_CONFLICT")
	}
	mark := deploymentRouteMarker(input.Route)
	headers := objectMapFromAny(objectMapFromAny(doc.HTTP.Middlewares["iquops-"+mark+"-revision"]["headers"])["customResponseHeaders"])
	actual, ok := strings.CutPrefix(stringValue(headers["X-IQuOps-Route"]), mark+":")
	if !ok {
		return false, errors.New("DEPLOYMENT_ROUTE_CONFLICT")
	}
	if actual == input.Revision {
		return true, nil
	}
	for _, s := range possibleRouteSnapshots(input.Route) {
		if s["gatewayServerId"] == input.Gateway["id"] && s["revision"] == actual {
			return true, nil
		}
	}
	return false, errors.New("DEPLOYMENT_ROUTE_CONFLICT")
}
func retireGatewayLegacy(ctx context.Context, client *ssh.Client, input RouteRuntimeInput) error {
	file, _, backup := deploymentRoutePaths(input.Route)
	// 保留旧材料供维护恢复；标识阻止本版本的旧写入路径重新创建配置。
	command := "set -eu; mkdir -p " + shellQuote(traefikRemoteRoot+"/route-backups") + "; printf '%s' single_node > " + shellQuote(backup+".provider") + "; if [ -f " + shellQuote(file) + " ]; then mv " + shellQuote(file) + " " + shellQuote(backup+".adopted") + "; fi"
	if err := remoteRun(ctx, client, command); err != nil {
		return errors.New("GATEWAY_LEGACY_RETIRE_FAILED")
	}
	return nil
}
