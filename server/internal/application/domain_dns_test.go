package application

import (
	"context"
	"errors"
	"net"
	"reflect"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type fixedDomainIPResolver struct {
	addresses map[string][]net.IP
	errors    map[string]error
}

func (r fixedDomainIPResolver) LookupIP(_ context.Context, _ string, host string) ([]net.IP, error) {
	if err := r.errors[host]; err != nil {
		return nil, err
	}
	return r.addresses[host], nil
}

func TestNormalizeDomainServerIDs(t *testing.T) {
	state := domain.State{Servers: []domain.Object{{"id": "server_a"}, {"id": "server_b"}}}
	got, err := normalizeDomainServerIDs([]any{"server_a", "server_a", " server_b "}, state)
	if err != nil || !reflect.DeepEqual(got, []string{"server_a", "server_b"}) {
		t.Fatalf("关联服务器未规范化：%v，错误：%v", got, err)
	}
	for _, test := range []struct {
		name  string
		value any
		code  string
	}{
		{name: "未知服务器", value: []any{"missing"}, code: "DOMAIN_SERVER_NOT_FOUND"},
		{name: "非字符串标识", value: []any{1}, code: "DOMAIN_SERVER_IDS_INVALID"},
		{name: "空标识", value: []any{" "}, code: "DOMAIN_SERVER_IDS_INVALID"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := normalizeDomainServerIDs(test.value, state); err == nil || err.Error() != test.code {
				t.Fatalf("期望错误 %s，实际为 %v", test.code, err)
			}
		})
	}
	normalized, err := normalizeDomainAsset("domains", domain.Object{
		"name": "app.example.test", "serverIds": []any{"server_a"},
	}, state, nil)
	if err != nil || !reflect.DeepEqual(normalized["serverIds"], []string{"server_a"}) {
		t.Fatalf("域名资源没有持久化通用服务器关联：%v，错误：%v", normalized, err)
	}
}

func TestDomainServerAssociationBlocksDeletingBoundServer(t *testing.T) {
	state := domain.State{Domains: []domain.Object{{
		"id": "domain_a", "name": "app.example.test", "serverIds": []string{"server_a"},
	}}}
	impact := calculateServerReferenceImpact(state, "server_a")
	if !impact.HasReason("SERVER_REFERENCED_BY_DOMAIN") {
		t.Fatalf("删除域名关联服务器时没有报告引用影响：%+v", impact)
	}
}

func TestCheckDomainDNSReportsEachGenericServerBinding(t *testing.T) {
	resolver := fixedDomainIPResolver{addresses: map[string][]net.IP{
		"app.example.test":     {net.ParseIP("192.0.2.10"), net.ParseIP("2001:db8::10")},
		"gateway.example.test": {net.ParseIP("192.0.2.10")},
	}}
	asset := domain.Object{"id": "domain_a", "name": "app.example.test", "serverIds": []string{"server_a", "server_b"}}
	servers := []domain.Object{
		{"id": "server_a", "name": "入口一", "publicHost": "192.0.2.10"},
		{"id": "server_b", "name": "入口二", "publicHost": "192.0.2.11"},
		{"id": "server_c", "name": "备用入口", "publicHost": "gateway.example.test"},
	}
	result, err := checkDomainDNS(context.Background(), asset, servers, resolver)
	if err != nil {
		t.Fatal(err)
	}
	if result.Status != "mismatch" || len(result.Bindings) != 2 {
		t.Fatalf("整体核验状态或关联数量错误：%+v", result)
	}
	if result.Bindings[0].Status != "matched" || result.Bindings[1].Status != "mismatch" {
		t.Fatalf("各服务器的核验状态错误：%+v", result.Bindings)
	}
	if !reflect.DeepEqual(result.ObservedAddresses, []string{"192.0.2.10", "2001:db8::10"}) {
		t.Fatalf("A/AAAA 地址没有规范排序：%v", result.ObservedAddresses)
	}
	if !reflect.DeepEqual(result.Bindings[0].ExpectedAddresses, []string{"192.0.2.10"}) {
		t.Fatalf("服务器公网地址未作为预期记录：%v", result.Bindings[0].ExpectedAddresses)
	}
	if result.Bindings[1].ExpectedAddresses[0] != "192.0.2.11" {
		t.Fatalf("第二台服务器的预期地址错误：%v", result.Bindings[1].ExpectedAddresses)
	}
}

func TestCheckDomainDNSHandlesUnresolvableAndMissingServers(t *testing.T) {
	resolver := fixedDomainIPResolver{
		addresses: map[string][]net.IP{"unresolvable.example.test": {net.ParseIP("192.0.2.20")}},
		errors:    map[string]error{"broken.example.test": errors.New("lookup failed")},
	}
	result, err := checkDomainDNS(context.Background(), domain.Object{
		"id": "domain_a", "name": "broken.example.test", "serverIds": []string{"server_a", "removed_server"},
	}, []domain.Object{{"id": "server_a", "name": "入口", "publicHost": "192.0.2.20"}}, resolver)
	if err != nil {
		t.Fatal(err)
	}
	if result.Status != "unresolvable" || result.Bindings[0].Status != "unresolvable" || result.Bindings[1].Status != "server_missing" {
		t.Fatalf("无法解析或失效关联没有按条呈现：%+v", result)
	}
}

func TestCheckDomainDNSReportsUnexpectedRecords(t *testing.T) {
	resolver := fixedDomainIPResolver{addresses: map[string][]net.IP{
		"app.example.test": {net.ParseIP("192.0.2.40"), net.ParseIP("192.0.2.41")},
	}}
	result, err := checkDomainDNS(context.Background(), domain.Object{
		"id": "domain_a", "name": "app.example.test", "serverIds": []string{"server_a"},
	}, []domain.Object{{"id": "server_a", "name": "入口", "publicHost": "192.0.2.40"}}, resolver)
	if err != nil {
		t.Fatal(err)
	}
	if result.Status != "mismatch" || result.Bindings[0].Status != "matched" {
		t.Fatalf("多余 DNS 记录没有标记整体不匹配：%+v", result)
	}
}

func TestCheckDomainDNSResolvesHostnamePublicHost(t *testing.T) {
	resolver := fixedDomainIPResolver{addresses: map[string][]net.IP{
		"app.example.test":    {net.ParseIP("192.0.2.30"), net.ParseIP("2001:db8::30")},
		"server.example.test": {net.ParseIP("192.0.2.30"), net.ParseIP("2001:db8::30")},
	}}
	result, err := checkDomainDNS(context.Background(), domain.Object{
		"id": "domain_a", "name": "app.example.test", "serverIds": []string{"server_a"},
	}, []domain.Object{{"id": "server_a", "name": "入口", "publicHost": "server.example.test"}}, resolver)
	if err != nil {
		t.Fatal(err)
	}
	if result.Status != "matched" || result.Bindings[0].Status != "matched" || len(result.Bindings[0].ExpectedAddresses) != 2 {
		t.Fatalf("服务器公网主机名没有解析后参与比较：%+v", result)
	}
}
