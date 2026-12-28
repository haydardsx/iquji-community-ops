package gateway

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
)

var resourcePattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,160}$`)

var domainPattern = regexp.MustCompile(`(?i)^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$`)

func itoa(v int) string { return strconv.Itoa(v) }

func marker(id string) string           { sum := sha256.Sum256([]byte(id)); return hex.EncodeToString(sum[:12]) }
func routeMapKey(app, id string) string { return tupleKey(app, id) }
func tupleKey(parts ...string) string   { data, _ := json.Marshal(parts); return string(data) }
func healthKey(app string, t BackendTarget) string {
	policy, _ := json.Marshal(t.Health)
	return tupleKey(app, t.ID, t.Generation, net.JoinHostPort(t.Address, itoa(t.Port)), string(policy))
}
func validDomain(v string) bool {
	return len(v) <= 253 && domainPattern.MatchString(v) && !strings.Contains(v, "..")
}
func validPath(v string) bool {
	u, e := url.ParseRequestURI(v)
	return e == nil && strings.HasPrefix(v, "/") && u.Host == "" && u.RawQuery == "" && !strings.ContainsAny(v, "\r\n\x00")
}
func validateRoute(s RouteSpec) error {
	if s.ID == "" || s.ApplicationID == "" || s.Revision == "" || len(s.ID) > 256 || len(s.ApplicationID) > 256 || len(s.Revision) > 256 || len(s.Domains) == 0 || len(s.Rules) == 0 {
		return errors.New("GATEWAY_ROUTE_INVALID")
	}
	for _, d := range s.Domains {
		if !validDomain(d.Name) || d.Name != strings.ToLower(d.Name) || d.Upgrade && !d.TLS {
			return errors.New("GATEWAY_DOMAIN_INVALID")
		}
	}
	for _, r := range s.Rules {
		if !validPath(r.Path) || (r.PathHandling != "" && r.PathHandling != "preserve" && r.PathHandling != "strip_prefix" && r.PathHandling != "rewrite") || r.PathHandling == "rewrite" && !validPath(r.RewriteTargetPath) {
			return errors.New("GATEWAY_RULE_INVALID")
		}
		if strings.HasPrefix(r.Path, "/.well-known/acme-challenge/") {
			return errors.New("GATEWAY_CHALLENGE_PATH_RESERVED")
		}
	}
	if s.Redirect != nil {
		if !validDomain(s.Redirect.TargetHost) || (s.Redirect.Scheme != "http" && s.Redirect.Scheme != "https") || s.Redirect.TargetPort < 0 || s.Redirect.TargetPort > 65535 {
			return errors.New("GATEWAY_REDIRECT_INVALID")
		}
		return nil
	}
	if s.BackendTransport != nil {
		v := s.BackendTransport
		if !validDomain(v.ServerName) {
			return errors.New("GATEWAY_TRANSPORT_INVALID")
		}
		for _, file := range []string{v.RootCA, v.Certificate, v.Key} {
			if !strings.HasPrefix(file, "/certificates/jenkins-") || path.Clean(file) != file || strings.ContainsAny(file, "\r\n\x00") {
				return errors.New("GATEWAY_TRANSPORT_INVALID")
			}
		}
	}
	seen := map[string]bool{}
	weights := map[string]int{}
	for _, t := range s.Targets {
		if t.ID == "" || seen[t.ID] || t.SlotKey == "" || (net.ParseIP(t.Address) == nil && !validDomain(t.Address)) || t.Port < 1 || t.Port > 65535 || t.Weight < 0 || t.Weight > 100000 || (t.State != "active" && t.State != "draining") || !validHealth(t.Health) || (t.Scheme != "" && t.Scheme != "http" && t.Scheme != "https") {
			return errors.New("GATEWAY_TARGET_INVALID")
		}
		seen[t.ID] = true
		if weight, ok := weights[t.SlotKey]; ok && weight != t.Weight {
			return errors.New("GATEWAY_SLOT_WEIGHT_MISMATCH")
		}
		weights[t.SlotKey] = t.Weight
	}
	sources := map[string]BackendSource{}
	for _, source := range s.Sources {
		if !resourcePattern.MatchString(source.ServiceID) || !resourcePattern.MatchString(source.NetworkID) || source.Replicas < 1 || source.Replicas > 10000 || source.SlotKey == "" || len(source.SlotKey) > 160 || source.Port < 1 || source.Port > 65535 || source.Weight < 0 || source.Weight > 100000 || !validHealth(source.Health) || (source.Component != "" && source.Component != "frps") || source.Component != "" && !resourcePattern.MatchString(source.OwnerID) {
			return errors.New("GATEWAY_SOURCE_INVALID")
		}
		for _, name := range []string{source.ServiceName, source.LogicalServiceName, source.PortName} {
			if name != "" && !resourcePattern.MatchString(name) {
				return errors.New("GATEWAY_SOURCE_INVALID")
			}
		}
		if _, exists := sources[source.SlotKey]; exists {
			return errors.New("GATEWAY_SOURCE_INVALID")
		}
		sources[source.SlotKey] = source
	}
	if len(sources) > 0 {
		for _, target := range s.Targets {
			source, exists := sources[target.SlotKey]
			a, _ := json.Marshal(source.Health)
			b, _ := json.Marshal(target.Health)
			if !exists || target.Generation != source.Generation || target.Port != source.Port || target.Weight != source.Weight || string(a) != string(b) {
				return errors.New("GATEWAY_TARGET_SOURCE_MISMATCH")
			}
		}
	}
	if len(s.Targets) == 0 {
		return errors.New("GATEWAY_TARGET_REQUIRED")
	}
	return nil
}

func validHealth(policy HealthPolicy) bool {
	for _, code := range policy.StatusCodes {
		if code < 100 || code > 599 {
			return false
		}
	}
	if policy.Protocol == "tcp" {
		return policy.Path == "" && len(policy.StatusCodes) == 0
	}
	return (policy.Protocol == "" || policy.Protocol == "http") && validPath(policy.Path) && len(policy.StatusCodes) > 0
}
