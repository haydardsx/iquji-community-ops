package gateway

import "strings"

// 同域升级只占用 HTTP；允许它与保留 HTTPS 服务的业务路由共存。
func upgradeSharesBackend(a, b RouteSpec, host string) bool {
	if a.Redirect == nil {
		a, b = b, a
	}
	if a.Redirect == nil || b.Redirect != nil || a.Redirect.Scheme != "https" || a.Redirect.TargetHost != host {
		return false
	}
	for _, domain := range b.Domains {
		if domain.Name == host && domain.TLS {
			return true
		}
	}
	return false
}

func routeEntrypoint(route RouteSpec, domain Domain, secure bool) bool {
	if !secure {
		return !route.HTTPSOnly
	}
	return domain.TLS && (route.Redirect == nil || route.Redirect.TargetHost != domain.Name)
}

func routePriority(route RouteSpec, rule PathRule) int {
	if route.Redirect != nil {
		return 200000 + len(rule.Path)
	}
	return 100000 + len(rule.Path)
}

// 探测按实际入口和最长路径选择生效规则，不能把合法的域名升级误认为业务修订未加载。
func effectiveProbeRoute(s Snapshot, host, path string, secure bool) (RouteSpec, Domain) {
	var selected RouteSpec
	var selectedDomain Domain
	priority := 0
	for _, route := range s.Routes {
		for _, domain := range route.Domains {
			if domain.Name != host || !routeEntrypoint(route, domain, secure) {
				continue
			}
			for _, rule := range route.Rules {
				if next := routePriority(route, rule); strings.HasPrefix(path, rule.Path) && next > priority {
					selected, selectedDomain, priority = route, domain, next
				}
			}
		}
	}
	return selected, selectedDomain
}
