package httpapi

import (
	"net/http"
	"testing"
)

func TestDomainDNSCheckIsReadOnlyEndpoint(t *testing.T) {
	api := newTestAPI(t)
	response := api.request(t, http.MethodGet, "/secrets/domains/missing_domain/dns-check", nil)
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("缺失域名返回 HTTP %d", response.StatusCode)
	}
	body := decodeTestJSON[map[string]any](t, response)
	if body["errorCode"] != "DOMAIN_NOT_FOUND" {
		t.Fatalf("DNS 核验接口未识别资源错误：%v", body["errorCode"])
	}

	response = api.request(t, http.MethodPost, "/secrets/domains/missing_domain/dns-check", nil)
	if response.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("DNS 核验接口允许非只读请求，HTTP %d", response.StatusCode)
	}
}
