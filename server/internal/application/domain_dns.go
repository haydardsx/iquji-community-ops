package application

import (
	"context"
	"errors"
	"net"
	"slices"
	"strings"
	"time"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type domainIPResolver interface {
	LookupIP(context.Context, string, string) ([]net.IP, error)
}

// DomainDNSCheck 描述域名解析结果与每台关联服务器公网地址的匹配情况。
type DomainDNSCheck struct {
	DomainID          string                  `json:"domainId"`
	DomainName        string                  `json:"domainName"`
	Status            string                  `json:"status"`
	ObservedAddresses []string                `json:"observedAddresses"`
	Bindings          []DomainDNSBindingCheck `json:"bindings"`
	CheckedAt         string                  `json:"checkedAt"`
}

// DomainDNSBindingCheck 表示一条域名与服务器的通用关联核验结果。
type DomainDNSBindingCheck struct {
	ServerID          string   `json:"serverId"`
	ServerName        string   `json:"serverName"`
	PublicHost        string   `json:"publicHost"`
	Status            string   `json:"status"`
	ExpectedAddresses []string `json:"expectedAddresses"`
	ObservedAddresses []string `json:"observedAddresses"`
}

// CheckDomainDNS 只读取 DNS 和服务器资料，不会修改域名关联或其他插件配置。
func (r *Runtime) CheckDomainDNS(ctx context.Context, domainID string) (DomainDNSCheck, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return DomainDNSCheck{}, err
	}
	asset := findObject(state.Domains, domainID)
	if asset == nil {
		return DomainDNSCheck{}, errors.New("DOMAIN_NOT_FOUND")
	}
	return checkDomainDNS(ctx, asset, state.Servers, net.DefaultResolver)
}

func checkDomainDNS(ctx context.Context, asset domain.Object, servers []domain.Object, resolver domainIPResolver) (DomainDNSCheck, error) {
	lookupCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	name := strings.TrimSuffix(strings.TrimSpace(stringValue(asset["name"])), ".")
	observed, lookupErr := resolveHostAddresses(lookupCtx, resolver, name)
	if ctx.Err() != nil {
		return DomainDNSCheck{}, ctx.Err()
	}

	result := DomainDNSCheck{
		DomainID:          stringValue(asset["id"]),
		DomainName:        name,
		Status:            "matched",
		ObservedAddresses: observed,
		Bindings:          []DomainDNSBindingCheck{},
		CheckedAt:         domain.Now(),
	}
	if lookupErr != nil {
		result.Status = "unresolvable"
	}
	serverByID := make(map[string]domain.Object, len(servers))
	for _, server := range servers {
		serverByID[stringValue(server["id"])] = server
	}
	expectedCache := map[string][]string{}
	expectedErrors := map[string]error{}
	expectedAddresses := map[string]bool{}
	for _, serverID := range objectStringSlice(asset["serverIds"]) {
		server := serverByID[serverID]
		binding := DomainDNSBindingCheck{
			ServerID:          serverID,
			Status:            "matched",
			ObservedAddresses: slices.Clone(observed),
			ExpectedAddresses: []string{},
		}
		if server == nil {
			binding.Status = "server_missing"
			result.Bindings = append(result.Bindings, binding)
			if result.Status == "matched" {
				result.Status = "unresolvable"
			}
			continue
		}
		binding.ServerName = stringValue(server["name"])
		binding.PublicHost = strings.TrimSpace(stringValue(server["publicHost"]))
		if _, cached := expectedCache[binding.PublicHost]; !cached {
			expectedCache[binding.PublicHost], expectedErrors[binding.PublicHost] = resolveHostAddresses(lookupCtx, resolver, binding.PublicHost)
		}
		binding.ExpectedAddresses = slices.Clone(expectedCache[binding.PublicHost])
		for _, address := range binding.ExpectedAddresses {
			expectedAddresses[address] = true
		}
		switch {
		case lookupErr != nil || expectedErrors[binding.PublicHost] != nil:
			binding.Status = "unresolvable"
			result.Status = "unresolvable"
		case !addressesContainAll(binding.ExpectedAddresses, observed):
			binding.Status = "mismatch"
			if result.Status == "matched" {
				result.Status = "mismatch"
			}
		}
		result.Bindings = append(result.Bindings, binding)
	}
	if len(result.Bindings) == 0 && result.Status == "matched" {
		result.Status = "unbound"
	} else if len(result.Bindings) > 0 && result.Status != "unresolvable" {
		if !sameAddressSet(expectedAddresses, observed) {
			result.Status = "mismatch"
		} else {
			result.Status = "matched"
		}
	}
	return result, nil
}

func resolveHostAddresses(ctx context.Context, resolver domainIPResolver, host string) ([]string, error) {
	host = strings.TrimSuffix(strings.TrimSpace(host), ".")
	if host == "" {
		return []string{}, errors.New("DOMAIN_DNS_HOST_REQUIRED")
	}
	if ip := net.ParseIP(strings.Trim(host, "[]")); ip != nil {
		return []string{canonicalIP(ip)}, nil
	}
	addresses, err := resolver.LookupIP(ctx, "ip", host)
	if err != nil {
		return []string{}, err
	}
	values := make([]string, 0, len(addresses))
	seen := map[string]bool{}
	for _, address := range addresses {
		if address == nil {
			continue
		}
		value := canonicalIP(address)
		if value != "" && !seen[value] {
			values = append(values, value)
			seen[value] = true
		}
	}
	slices.Sort(values)
	if len(values) == 0 {
		return []string{}, errors.New("DOMAIN_DNS_NO_ADDRESS")
	}
	return values, nil
}

func canonicalIP(address net.IP) string {
	if ipv4 := address.To4(); ipv4 != nil {
		return ipv4.String()
	}
	return address.To16().String()
}

func addressesContainAll(expected, observed []string) bool {
	if len(expected) == 0 {
		return false
	}
	values := stringSet(observed)
	for _, address := range expected {
		if !values[address] {
			return false
		}
	}
	return true
}

func sameAddressSet(expected map[string]bool, observed []string) bool {
	if len(expected) != len(observed) {
		return false
	}
	for _, address := range observed {
		if !expected[address] {
			return false
		}
	}
	return true
}

func normalizeDomainServerIDs(value any, state domain.State) ([]string, error) {
	var values []string
	switch typed := value.(type) {
	case nil:
		values = []string{}
	case []string:
		values = typed
	case []any:
		values = make([]string, 0, len(typed))
		for _, item := range typed {
			id, ok := item.(string)
			if !ok {
				return nil, errors.New("DOMAIN_SERVER_IDS_INVALID")
			}
			values = append(values, id)
		}
	default:
		return nil, errors.New("DOMAIN_SERVER_IDS_INVALID")
	}
	result := make([]string, 0, len(values))
	seen := map[string]bool{}
	for _, raw := range values {
		id := strings.TrimSpace(raw)
		if id == "" {
			return nil, errors.New("DOMAIN_SERVER_IDS_INVALID")
		}
		if findObject(state.Servers, id) == nil {
			return nil, errors.New("DOMAIN_SERVER_NOT_FOUND")
		}
		if !seen[id] {
			result = append(result, id)
			seen[id] = true
		}
	}
	return result, nil
}
