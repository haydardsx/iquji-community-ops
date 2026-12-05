package application

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

var inventoryDomainRule = regexp.MustCompile(`^Host\(("(?:[^"\\]|\\.)*")\)$`)

// 仅恢复受管生成器的同域永久 HTTPS 升级，额外规则或不同目标均不推断为升级。
func parseInventoryUpgrade(marker, raw string) domain.Object {
	if !deploymentRevisionPattern.MatchString(marker) {
		return nil
	}
	var document domain.Object
	if json.Unmarshal([]byte(raw), &document) != nil {
		return nil
	}
	httpConfig := objectMapFromAny(document["http"])
	prefix := "iquops-" + marker
	router := objectMapFromAny(objectMapFromAny(httpConfig["routers"])[prefix+"-http"])
	match := inventoryDomainRule.FindStringSubmatch(stringValue(router["rule"]))
	if len(match) != 2 {
		return nil
	}
	host, err := strconv.Unquote(match[1])
	if err != nil || !validDomainName(host) {
		return nil
	}
	middlewares := objectMapFromAny(httpConfig["middlewares"])
	headers := objectMapFromAny(objectMapFromAny(objectMapFromAny(middlewares[prefix+"-revision"])["headers"])["customResponseHeaders"])
	revision, ok := strings.CutPrefix(stringValue(headers["X-IQuOps-Route"]), marker+":")
	if !ok || !deploymentRevisionPattern.MatchString(revision) {
		return nil
	}
	expected := domain.Object{"http": domain.Object{
		"routers": domain.Object{prefix + "-http": domain.Object{"rule": "Host(" + strconv.Quote(host) + ")", "entryPoints": []string{"web"}, "priority": 10000, "middlewares": []string{prefix + "-revision", prefix + "-redirect"}, "service": "noop@internal"}},
		"middlewares": domain.Object{
			prefix + "-revision": domain.Object{"headers": domain.Object{"customResponseHeaders": domain.Object{"X-IQuOps-Route": marker + ":" + revision}}},
			prefix + "-redirect": redirectMiddleware(host, domain.Object{"scheme": "https", "targetHost": host, "mode": "permanent"}),
		},
	}}
	if deploymentDigest(document) != deploymentDigest(expected) {
		return nil
	}
	return domain.Object{"name": host, "remoteRouteMarker": marker, "revision": revision}
}

// 跳转必须关联同一入口上已核验的应用 TLS 域名；孤立文件不创建资产。
func attachInventoryUpgrades(apps, upgrades []domain.Object, gateway string) {
	for _, app := range apps {
		for _, route := range objectSlice(app["routes"]) {
			if route["gatewayServerId"] != gateway || route["provider"] == "single_node" {
				continue
			}
			for _, asset := range objectSlice(route["domains"]) {
				if asset["tls"] != true {
					continue
				}
				var observed domain.Object
				for _, upgrade := range upgrades {
					if strings.EqualFold(stringValue(asset["name"]), stringValue(upgrade["name"])) {
						if observed != nil {
							observed = nil
							break
						}
						observed = upgrade
					}
				}
				if observed != nil {
					asset["legacyUpgrade"] = cloneObject(observed)
				}
			}
		}
	}
}

func importInventoryUpgrade(asset, observed, route domain.Object, gateway, cluster string, server domain.Object) {
	upgrade := objectMapFromAny(observed["legacyUpgrade"])
	if len(upgrade) == 0 || len(objectMapFromAny(asset["redirectRuntime"])) > 0 {
		return
	}
	marker, revision := stringValue(upgrade["remoteRouteMarker"]), stringValue(upgrade["revision"])
	if !deploymentRevisionPattern.MatchString(marker) || !deploymentRevisionPattern.MatchString(revision) || !strings.EqualFold(stringValue(upgrade["name"]), stringValue(asset["name"])) {
		return
	}
	draft := domain.Object{"targetDomainId": asset["id"], "gatewayServerId": gateway, "scheme": "https", "mode": "permanent"}
	status := "active"
	if asset["redirect"] == nil {
		asset["redirect"] = cloneObject(draft)
	} else if deploymentDigest(asset["redirect"]) != deploymentDigest(draft) {
		// 现场事实与用户草稿分别保留，不用发现结果覆盖待发布编辑。
		status = "pending"
	}
	metrics := serverRuntimeMetrics(server)
	draft["targetHost"] = asset["name"]
	snapshot := domain.Object{
		"gatewayServerId": gateway, "clusterId": cluster, "network": route["network"],
		"remoteRouteMarker": marker, "revision": revision, "redirect": draft,
		"domains": []domain.Object{{"id": asset["id"], "name": asset["name"], "tls": false}}, "rules": []domain.Object{{"path": "/"}},
		"httpPort": numberOrDefault(metrics["traefikHttpPort"], 80), "httpsPort": numberOrDefault(metrics["traefikHttpsPort"], 443),
	}
	asset["redirectRuntime"] = domain.Object{"status": status, "legacyUpgrade": true, "lastApplied": snapshot}
}

func inheritedDomainUpgrade(asset domain.Object, gateway string) bool {
	runtime := objectMapFromAny(asset["redirectRuntime"])
	if runtime["legacyUpgrade"] != true {
		return false
	}
	actual := stringValue(objectMapFromAny(runtime["lastApplied"])["gatewayServerId"])
	return actual == "" || actual == gateway
}
