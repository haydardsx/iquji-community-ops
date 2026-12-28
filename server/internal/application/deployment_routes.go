package application

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

func deploymentRouteMarker(route domain.Object) string {
	if s := stringValue(route["remoteRouteMarker"]); deploymentRevisionPattern.MatchString(s) {
		return s
	}
	return routeRevision(route["id"])
}
func deploymentRoutePaths(route domain.Object) (string, string, string) {
	name := "route-" + deploymentRouteMarker(route)
	return traefikRemoteRoot + "/dynamic/" + name + ".yml", traefikRemoteRoot + "/dynamic/" + name + ".staged", traefikRemoteRoot + "/route-backups/" + name + ".previous"
}
func publishedRouteMetadata(input RouteRuntimeInput) domain.Object {
	ids := domain.Object{}
	for _, d := range input.Domains {
		if id := stringValue(d["id"]); deploymentID(id) {
			ids[stringValue(d["name"])] = id
		}
	}
	payload, _ := json.Marshal(domain.Object{"routeId": input.Route["id"], "applicationId": input.ApplicationID, "domains": ids})
	// 此中间件未挂到任何 router，标识只保存在网关配置里。
	return domain.Object{"headers": domain.Object{"customRequestHeaders": domain.Object{"X-IQuOps-Inventory": string(payload)}}}
}

// 锁由同一条 SSH 会话持有，发布、核验和失败回滚之间其他电脑不能替换同一文件。
func lockDeploymentRoute(ctx context.Context, client *ssh.Client, input RouteRuntimeInput) (func(), error) {
	return lockRemoteGatewayFile(ctx, client, "route-"+deploymentRouteMarker(input.Route)+".lock")
}

// 同一网关的路由变更共享锁，避免其他客户端在核验前替换配置。
func lockGatewayMutation(ctx context.Context, client *ssh.Client) (func(), error) {
	return lockRemoteGatewayFile(ctx, client, "gateway-mutations.lock")
}

func lockRemoteGatewayFile(ctx context.Context, client *ssh.Client, filename string) (func(), error) {
	session, err := client.NewSession()
	if err != nil {
		return nil, err
	}
	stdin, err := session.StdinPipe()
	if err != nil {
		_ = session.Close()
		return nil, err
	}
	stdout, err := session.StdoutPipe()
	if err != nil {
		_ = session.Close()
		return nil, err
	}
	dir := traefikRemoteRoot + "/route-backups"
	lock := dir + "/" + filename
	// 在当前会话的文件描述符上持锁，兼容 BusyBox 和 util-linux 的 flock。
	command := "set -eu; mkdir -p " + shellQuote(dir) + "; exec 9>" + shellQuote(lock) +
		"; i=0; until flock -n 9; do i=$((i+1)); [ \"$i\" -lt 40 ] || exit 1; sleep 1; done; printf 'locked\\n'; exec cat >/dev/null"
	if err = session.Start(command); err != nil {
		_ = session.Close()
		return nil, err
	}
	release := func() { _ = stdin.Close(); _ = session.Close() }
	ready := make(chan bool, 1)
	go func() {
		line, e := bufio.NewReader(io.LimitReader(stdout, 16)).ReadString('\n')
		ready <- e == nil && line == "locked\n"
	}()
	select {
	case ok := <-ready:
		if ok {
			return release, nil
		}
	case <-ctx.Done():
		release()
		return nil, ctx.Err()
	}
	release()
	return nil, errors.New("DEPLOYMENT_ROUTE_CONFLICT")
}

// 对已接管的旧文件校验现有标记，防止对同一入口提交过期的路由草稿。
func checkRecoveredRoute(ctx context.Context, client *ssh.Client, input RouteRuntimeInput, removing bool) error {
	_, _, backup := deploymentRoutePaths(input.Route)
	if err := remoteRun(ctx, client, "test ! -e "+shellQuote(backup+".provider")); err != nil {
		return errors.New("ROUTE_GATEWAY_PROVIDER_REQUIRED")
	}
	if input.ApplicationID == "" && len(possibleRouteSnapshots(input.Route)) == 0 && stringValue(input.Route["remoteRouteMarker"]) == "" {
		return nil
	}
	path, _, _ := deploymentRoutePaths(input.Route)
	raw, err := inventoryCommand(ctx, client, "if [ -f "+shellQuote(path)+" ] && [ ! -L "+shellQuote(path)+" ]; then cat "+shellQuote(path)+"; fi && printf '\\n__IQUOPS_OK__'", 512<<10)
	if err != nil {
		return err
	}
	if raw == "" {
		if !removing {
			for _, snap := range possibleRouteSnapshots(input.Route) {
				if snap["gatewayServerId"] == input.Gateway["id"] {
					return errors.New("DEPLOYMENT_ROUTE_CONFLICT")
				}
			}
		}
		return nil
	}
	var cfg struct {
		HTTP struct{ Middlewares map[string]domain.Object }
	}
	if json.Unmarshal([]byte(raw), &cfg) != nil {
		return errors.New("DEPLOYMENT_ROUTE_CONFLICT")
	}
	marker := deploymentRouteMarker(input.Route)
	header := objectMapFromAny(objectMapFromAny(cfg.HTTP.Middlewares["iquops-"+marker+"-revision"]["headers"])["customResponseHeaders"])
	actual, ok := strings.CutPrefix(stringValue(header["X-IQuOps-Route"]), marker+":")
	if !ok {
		return errors.New("DEPLOYMENT_ROUTE_CONFLICT")
	}
	if input.Revision == actual {
		return nil
	}
	for _, snap := range possibleRouteSnapshots(input.Route) {
		if snap["gatewayServerId"] == input.Gateway["id"] && snap["revision"] == actual {
			return nil
		}
	}
	return errors.New("DEPLOYMENT_ROUTE_CONFLICT")
}
