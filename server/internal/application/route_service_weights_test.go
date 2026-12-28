package application

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func TestRouteBackendInspectionSkipsZeroWeightServices(t *testing.T) {
	gateway := `[{"Spec":{"Labels":{"iquops.owner":"iquops","iquops.component":"traefik_gateway"},"TaskTemplate":{"Networks":[{"Target":"net"}]}}}]`
	backend := `[{"Spec":{"Labels":{"iquops.owner":"iquops","iquops.application-id":"app","iquops.service-slot":"blue","iquops.port.web":"http/8080"},"TaskTemplate":{"Networks":[{"Target":"net"}]}}}]`
	client, _, _ := runtimeProbeSSH(t, func(command string) (string, uint32) {
		switch {
		case strings.Contains(command, "docker info"):
			return `{"LocalNodeState":"active","ControlAvailable":true}`, 0
		case strings.Contains(command, "docker network inspect"):
			if strings.Contains(command, "{{.Id}}") {
				return "net|overlay|swarm", 0
			}
			return "overlay|swarm", 0
		case strings.Contains(command, "'gateway'"):
			return gateway, 0
		case strings.Contains(command, "'app-blue'"):
			return backend, 0
		}
		return "", 1
	})
	input := RouteRuntimeInput{Network: "net", TraefikName: "gateway", ApplicationID: "app", Services: []domain.Object{
		{"serviceName": "app-green", "slotKey": "green", "portName": "web", "weight": 0},
		{"serviceName": "app-blue", "slotKey": "blue", "portName": "web"},
	}}
	backends, err := inspectRouteBackends(context.Background(), client, input)
	if err != nil || len(backends) != 1 || backends[0]["name"] != "app-blue" || backends[0]["weight"] != 1 {
		t.Fatal("零权重应跳过探测，缺省权重应为 1")
	}
}

func TestRuntimeServiceConfigurationRejectsRouteWeightFields(t *testing.T) {
	for _, key := range []string{"accessWeight", "weight"} {
		service := domain.Object{"slotKey": "one", "serviceName": "app-one", key: 3}
		if err := normalizeDeploymentRuntimeConfig(domain.EmptyState(), "", domain.Object{"services": []domain.Object{service}}); err == nil || err.Error() != "APPLICATION_SERVICE_CONFIG_INVALID" {
			t.Fatalf("运行服务仍接受入口权重 %s: %v", key, err)
		}
	}
}

func TestTraefikConfigurationKeepsTheSelectedRouteRatio(t *testing.T) {
	input := RouteRuntimeInput{Route: domain.Object{"id": "route_weighted"}, Domains: []domain.Object{{"name": "app.example.test"}}, Rules: []domain.Object{{"path": "/", "pathHandling": "preserve"}}}
	data, err := buildTraefikRoute(input, []domain.Object{{"name": "app-one", "port": 3000, "weight": 1}, {"name": "app-two", "port": 3000, "weight": 3}})
	if err != nil {
		t.Fatal(err)
	}
	document := domain.Object{}
	if err := json.Unmarshal(data, &document); err != nil {
		t.Fatal(err)
	}
	services := objectMapFromAny(objectMapFromAny(document["http"])["services"])
	for _, service := range services {
		weighted := objectSlice(objectMapFromAny(objectMapFromAny(service)["weighted"])["services"])
		if len(weighted) == 2 && numberValue(weighted[0]["weight"]) == 1 && numberValue(weighted[1]["weight"]) == 3 {
			return
		}
	}
	t.Fatal("Traefik 未保留入口比例")
}
