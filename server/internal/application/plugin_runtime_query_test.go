package application

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/gateway"
)

func TestPluginGatewayHealthOmitsTransportMaterial(t *testing.T) {
	status := gateway.Status{Driver: "traefik", Applications: map[string]gateway.AppliedRevision{"app": {ApplicationID: "app", Revision: "revision-one"}}, Routes: map[string]gateway.RouteSpec{"route": {BackendTransport: &gateway.BackendTransport{Key: "PRIVATE_MATERIAL", Certificate: "CERTIFICATE_MATERIAL"}}}}
	raw, err := json.Marshal(publicGatewayHealth(status))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "MATERIAL") || !strings.Contains(string(raw), "revision-one") {
		t.Fatal("健康接口泄露内部材料或丢失实际修订")
	}
}

func TestPluginGatewayHealthUsesRuntimeTargetsAndMatchingObservation(t *testing.T) {
	var status gateway.Status
	// 使用远端协议形状核验复合身份：声明目标已被运行时发现的当前 task 替代。
	err := json.Unmarshal([]byte(`{
  "driver":"traefik",
  "routes":{"[\"app\",\"route\"]":{"applicationId":"app","id":"route","revision":"v2","targets":[{"id":"old-task"}]}},
  "runtimeTargets":{"[\"app\",\"route\",\"v2\"]":[{"id":"new-task","generation":"g2","address":"192.0.2.2","port":8080,"health":{"path":"/ready","statusCodes":[200]}}]},
  "targets":{"[\"app\",\"new-task\",\"g2\",\"192.0.2.2:8080\",\"{\\\"path\\\":\\\"/ready\\\",\\\"statusCodes\\\":[200]}\"]":{"healthy":true,"successes":2,"failures":0,"observedAt":"2026-01-01T00:00:00Z"}}
}`), &status)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(publicGatewayHealth(status))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "old-task") || !strings.Contains(string(raw), `"observation":{"healthy":true`) {
		t.Fatalf("未展示当前 task 或匹配的健康结果: %s", raw)
	}
}
