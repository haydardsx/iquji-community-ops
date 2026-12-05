package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"time"
)

type object = map[string]any
type TraefikDriver struct {
	DynamicDir     string
	CertificateDir string
	ChallengeURL   string
	HTTPAddress    string
	HTTPSAddress   string
	Verify         func(context.Context, Snapshot) error
	previous       *Snapshot
}

func (d *TraefikDriver) Capabilities() Capabilities {
	return Capabilities{Driver: "traefik", Routes: true, Certificates: true, AtomicBatch: true, Health: true}
}
func (d *TraefikDriver) Apply(ctx context.Context, s Snapshot) error {
	data, err := RenderTraefik(s, d.ChallengeURL)
	if err != nil {
		return err
	}
	path := filepath.Join(d.DynamicDir, "iquops-tinyslb.yml")
	previous, readErr := os.ReadFile(path)
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		return readErr
	}
	if err = atomicFile(path, data, 0600); err != nil {
		return err
	}
	verify := d.Verify
	if verify == nil {
		verify = d.verifySnapshot
	}
	if err = verify(ctx, s); err != nil {
		if readErr == nil {
			if rollback := atomicFile(path, previous, 0600); rollback != nil {
				return errors.New("GATEWAY_ROLLBACK_FAILED")
			}
		} else {
			if rollback := os.Remove(path); rollback != nil && !errors.Is(rollback, os.ErrNotExist) {
				return errors.New("GATEWAY_ROLLBACK_FAILED")
			}
		}
		if d.previous != nil {
			recovery, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
			defer cancel()
			if rollback := verify(recovery, *d.previous); rollback != nil {
				return errors.New("GATEWAY_ROLLBACK_FAILED")
			}
		}
		return err
	}
	copy := copySnapshot(s)
	d.previous = &copy
	return nil
}

// RenderTraefik 生成整个 Tiny SLB 快照，文件替换使同一应用的全部路由共同切换。
func RenderTraefik(s Snapshot, challengeURL string) ([]byte, error) {
	u, err := url.Parse(challengeURL)
	if err != nil || u.Scheme != "http" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return nil, errors.New("GATEWAY_CHALLENGE_URL_INVALID")
	}
	services := object{"iquops-acme": object{"loadBalancer": object{"servers": []object{{"url": challengeURL}}}}}
	routers := object{"iquops-acme": object{"rule": "PathPrefix(`/.well-known/acme-challenge/`)", "priority": 2147482647, "entryPoints": []string{"web"}, "service": "iquops-acme"}}
	middlewares := object{}
	transports := object{}
	middlewares["iquops-snapshot"] = object{"headers": object{"customResponseHeaders": object{"X-IQuOps-Snapshot": snapshotRevision(s)}}}
	routers["iquops-snapshot"] = object{"rule": "Host(`tinyslb.internal.invalid`) && Path(`/.iquops/snapshot`)", "priority": 2147482646, "entryPoints": []string{"web"}, "service": "noop@internal", "middlewares": []string{"iquops-snapshot"}}
	keys := make([]string, 0, len(s.Routes))
	for k := range s.Routes {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		route := s.Routes[key]
		if err := validateRoute(route); err != nil {
			return nil, err
		}
		renderRoute(route, s, services, routers, middlewares)
		if v := route.BackendTransport; v != nil {
			transports["iquops-"+marker(routeMapKey(route.ApplicationID, route.ID))] = object{"serverName": v.ServerName, "rootCAs": []string{v.RootCA}, "certificates": []object{{"certFile": v.Certificate, "keyFile": v.Key}}}
		}
	}
	httpConfig := object{"services": services, "routers": routers, "middlewares": middlewares}
	if len(transports) > 0 {
		httpConfig["serversTransports"] = transports
	}
	return json.MarshalIndent(object{"http": httpConfig}, "", "  ")
}

func snapshotRevision(s Snapshot) string {
	copy := copySnapshot(s)
	for key, health := range copy.Targets {
		copy.Targets[key] = TargetHealth{Healthy: health.Healthy}
	}
	data, _ := json.Marshal(copy)
	return marker(string(data))
}

// VerifyApplied 回读当前已提交快照；幂等恢复也必须核验实际入口配置。
func (d *TraefikDriver) VerifyApplied(ctx context.Context, s Snapshot) error {
	if d.Verify != nil {
		return d.Verify(ctx, s)
	}
	return d.verifySnapshot(ctx, s)
}
func renderRoute(r RouteSpec, s Snapshot, services, routers, middlewares object) {
	prefix := "iquops-" + marker(routeMapKey(r.ApplicationID, r.ID))
	revisionMarker := r.Marker
	if revisionMarker == "" {
		revisionMarker = marker(r.ID)
	}
	middlewares[prefix+"-revision"] = object{"headers": object{"customResponseHeaders": object{"X-IQuOps-Route": revisionMarker + ":" + r.Revision}}}
	weighted := []object{}
	slots := map[string][]BackendTarget{}
	slotWeights := map[string]int{}
	for _, t := range effectiveTargets(s, r) {
		if t.State == "active" && t.Weight > 0 && s.Targets[healthKey(r.ApplicationID, t)].Healthy {
			slots[t.SlotKey] = append(slots[t.SlotKey], t)
			slotWeights[t.SlotKey] = t.Weight
		}
	}
	for _, slot := range sortedKeys(slots) {
		targets := slots[slot]
		sort.Slice(targets, func(i, j int) bool { return targets[i].ID < targets[j].ID })
		servers := []object{}
		for _, t := range targets {
			scheme := t.Scheme
			if scheme == "" {
				scheme = "http"
			}
			servers = append(servers, object{"url": scheme + "://" + net.JoinHostPort(t.Address, itoa(t.Port))})
		}
		name := prefix + "-" + marker(slot)
		lb := object{"servers": servers}
		if r.BackendTransport != nil {
			lb["serversTransport"] = prefix
		}
		services[name] = object{"loadBalancer": lb}
		weighted = append(weighted, object{"name": name, "weight": slotWeights[slot]})
	}
	if len(weighted) > 0 {
		services[prefix] = object{"weighted": object{"services": weighted}}
	} else {
		services[prefix] = object{"loadBalancer": object{"servers": []object{}}}
	}
	for di, domain := range r.Domains {
		for ri, rule := range r.Rules {
			name := prefix + "-d" + itoa(di) + "-r" + itoa(ri)
			chain := []string{prefix + "-revision"}
			service := prefix
			priority := routePriority(r, rule)
			switch rule.PathHandling {
			case "strip_prefix":
				middlewares[name+"-path"] = object{"stripPrefix": object{"prefixes": []string{rule.Path}}}
				chain = append(chain, name+"-path")
			case "rewrite":
				middlewares[name+"-path"] = object{"replacePath": object{"path": rule.RewriteTargetPath}}
				chain = append(chain, name+"-path")
			}
			if r.Redirect != nil {
				middlewares[name+"-redirect"] = redirectConfig(domain.Name, *r.Redirect)
				chain = append(chain, name+"-redirect")
				service = "noop@internal"
			}
			ruleText := "Host(" + strconv.Quote(domain.Name) + ") && PathPrefix(" + strconv.Quote(rule.Path) + ")"
			plain := object{"rule": ruleText, "entryPoints": []string{"web"}, "service": service, "priority": priority, "middlewares": chain}
			if routeEntrypoint(r, domain, false) {
				routers[name+"-http"] = plain
			}
			if routeEntrypoint(r, domain, true) {
				routers[name+"-https"] = object{"rule": ruleText, "entryPoints": []string{"websecure"}, "service": service, "priority": priority, "middlewares": chain, "tls": object{}}
			}
			if domain.Upgrade && r.Redirect == nil {
				middlewares[name+"-upgrade"] = object{"redirectScheme": object{"scheme": "https", "permanent": true}}
				plain["middlewares"] = []string{prefix + "-revision", name + "-upgrade"}
			}
		}
	}
}
func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
func redirectConfig(source string, r Redirect) object {
	host := r.TargetHost
	if r.TargetPort > 0 {
		host = net.JoinHostPort(host, itoa(r.TargetPort))
	}
	return object{"redirectRegex": object{"regex": "(?i)^https?://" + regexp.QuoteMeta(source) + "(?::[0-9]+)?(/.*)$", "replacement": r.Scheme + "://" + host + "${1}", "permanent": r.Permanent}}
}

func retry(ctx context.Context, check func() error) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var err error
	for {
		if err = check(); err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(200 * time.Millisecond):
		}
	}
}
