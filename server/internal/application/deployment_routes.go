package application

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"golang.org/x/crypto/ssh"
)

var generatedHostRule = regexp.MustCompile(`^Host\(("(?:[^"\\]|\\.)*")\) && PathPrefix\(("(?:[^"\\]|\\.)*")\)$`)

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
func readInventoryRoutes(ctx context.Context, client *ssh.Client, apps []domain.Object, gateway string) error {
	if len(apps) == 0 {
		return nil
	}
	provider, hasProvider, err := readInventoryGateway(ctx, client)
	if err != nil {
		return err
	}
	migrated := map[string]bool{}
	if hasProvider {
		migrated = appendGatewayInventoryRoutes(apps, provider, gateway)
	}
	dir := traefikRemoteRoot + "/dynamic"
	cmd := "if [ -d " + shellQuote(dir) + " ]; then for f in " + shellQuote(dir) + "/route-*.yml; do [ -f \"$f\" ] && [ ! -L \"$f\" ] && printf '%s\\n' \"${f##*/}\"; done; fi; printf '\\n__IQUOPS_OK__'"
	names, err := inventoryCommand(ctx, client, cmd, 65536)
	if err != nil {
		return err
	}
	upgrades := []domain.Object{}
	for _, name := range strings.Fields(names) {
		marker := strings.TrimSuffix(strings.TrimPrefix(name, "route-"), ".yml")
		if migrated[marker] || !deploymentRevisionPattern.MatchString(marker) || name != "route-"+marker+".yml" {
			continue
		}
		path := shellQuote(dir + "/" + name)
		raw, e := inventoryCommand(ctx, client, "[ ! -L "+path+" ] && cat "+path+" && printf '\\n__IQUOPS_OK__'", 512<<10)
		if e != nil {
			return e
		}
		app, route := parseInventoryRoute(marker, raw, apps)
		if app != nil && route != nil {
			route["gatewayServerId"] = gateway
			app["routes"] = append(objectSlice(app["routes"]), route)
		} else if upgrade := parseInventoryUpgrade(marker, raw); upgrade != nil {
			upgrades = append(upgrades, upgrade)
		}
	}
	attachInventoryUpgrades(apps, upgrades, gateway)
	return nil
}
func parseInventoryRoute(marker, raw string, apps []domain.Object) (domain.Object, domain.Object) {
	var doc struct {
		HTTP struct{ Services, Routers, Middlewares map[string]domain.Object }
	}
	if !deploymentRevisionPattern.MatchString(marker) || json.Unmarshal([]byte(raw), &doc) != nil {
		return nil, nil
	}
	prefix := "iquops-" + marker
	mws := doc.HTTP.Middlewares
	header := objectMapFromAny(objectMapFromAny(mws[prefix+"-revision"]["headers"])["customResponseHeaders"])
	revision, ok := strings.CutPrefix(stringValue(header["X-IQuOps-Route"]), marker+":")
	if !ok || !deploymentRevisionPattern.MatchString(revision) {
		return nil, nil
	}
	backends := objectSlice(objectMapFromAny(doc.HTTP.Services[prefix]["weighted"])["services"])
	if len(backends) == 0 {
		return nil, nil
	}
	var owner domain.Object
	bindings := []domain.Object{}
	for _, ref := range backends {
		targets := objectSlice(objectMapFromAny(doc.HTTP.Services[stringValue(ref["name"])]["loadBalancer"])["servers"])
		if len(targets) != 1 {
			return nil, nil
		}
		u, err := url.Parse(stringValue(targets[0]["url"]))
		if err != nil || u.Scheme != "http" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
			return nil, nil
		}
		port, err := strconv.Atoi(u.Port())
		if err != nil {
			return nil, nil
		}
		var app, svc domain.Object
		for _, a := range apps {
			if s := findObjectBy(objectSlice(a["services"]), "serviceName", u.Hostname()); s != nil {
				if app != nil {
					return nil, nil
				}
				app, svc = a, s
			}
		}
		if app == nil || owner != nil && owner["applicationId"] != app["applicationId"] {
			return nil, nil
		}
		owner = app
		portName := ""
		for _, p := range objectSlice(svc["ports"]) {
			if p["protocol"] == "http" && numberValue(p["containerPort"]) == port {
				portName = stringValue(p["name"])
				break
			}
		}
		bindings = append(bindings, domain.Object{"slotKey": svc["slotKey"], "serviceName": svc["serviceName"], "portName": portName, "weight": ref["weight"]})
	}
	domains, rules := []domain.Object{}, []domain.Object{}
	keys := make([]string, 0, len(doc.HTTP.Routers))
	for k := range doc.HTTP.Routers {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		router := doc.HTTP.Routers[key]
		if router["service"] != prefix {
			return nil, nil
		}
		match := generatedHostRule.FindStringSubmatch(stringValue(router["rule"]))
		if len(match) != 3 {
			return nil, nil
		}
		host, err := strconv.Unquote(match[1])
		if err != nil || !validDomainName(host) {
			return nil, nil
		}
		path, err := strconv.Unquote(match[2])
		if err != nil || !strings.HasPrefix(path, "/") || strings.ContainsAny(path, "\r\n\x00") {
			return nil, nil
		}
		d := findObjectBy(domains, "name", host)
		if d == nil {
			d = domain.Object{"name": host, "tls": false}
			domains = append(domains, d)
		}
		if tls, ok := router["tls"]; ok {
			d["tls"] = true
			d["certResolver"] = stringValue(objectMapFromAny(tls)["certResolver"])
		}
		rule := domain.Object{"path": path, "pathHandling": "preserve"}
		chain := objectStringSlice(router["middlewares"])
		if !containsString(chain, prefix+"-revision") {
			return nil, nil
		}
		for _, name := range chain {
			if name == prefix+"-revision" {
				continue
			}
			mw := mws[name]
			if v := objectMapFromAny(mw["stripPrefix"]); len(v) > 0 {
				if p := objectStringSlice(v["prefixes"]); len(p) != 1 || p[0] != path {
					return nil, nil
				}
				rule["pathHandling"] = "strip_prefix"
			} else if v := objectMapFromAny(mw["replacePath"]); len(v) > 0 {
				rule["pathHandling"], rule["rewriteTargetPath"] = "rewrite", v["path"]
			} else if mw["redirectRegex"] == nil {
				return nil, nil
			}
		}
		if old := findObjectBy(rules, "path", path); old == nil {
			rules = append(rules, rule)
		} else if routeRevision(old) != routeRevision(rule) {
			return nil, nil
		}
	}
	if len(domains) == 0 {
		return nil, nil
	}
	route := domain.Object{"remoteRouteMarker": marker, "revision": revision, "domains": domains, "rules": rules, "services": bindings}
	headers := objectMapFromAny(objectMapFromAny(mws[prefix+"-inventory"]["headers"])["customRequestHeaders"])
	var meta struct {
		RouteID       string
		ApplicationID string
		Domains       map[string]string
	}
	if json.Unmarshal([]byte(stringValue(headers["X-IQuOps-Inventory"])), &meta) == nil && meta.ApplicationID == stringValue(owner["applicationId"]) && deploymentID(meta.RouteID) {
		route["routeId"] = meta.RouteID
		for _, d := range domains {
			if id := meta.Domains[stringValue(d["name"])]; deploymentID(id) {
				d["id"] = id
			}
		}
	}
	return owner, route
}

// 锁由同一条 SSH 会话持有，发布、核验和失败回滚之间其他电脑不能替换同一文件。
func lockDeploymentRoute(ctx context.Context, client *ssh.Client, input RouteRuntimeInput) (func(), error) {
	return lockRemoteGatewayFile(ctx, client, "route-"+deploymentRouteMarker(input.Route)+".lock")
}

// 同一网关的路由变更和旧代清理共享锁，防止另一客户端把待清理服务重新接流。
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
