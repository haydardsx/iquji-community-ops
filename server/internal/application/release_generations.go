package application

import (
	"context"
	"errors"
	"net/url"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const releaseGenerationCleanup = "cleanup_application_generation"

// 旧配置维持维护发布；启用不停机发布必须明确提供业务就绪检查。
func generationRelease(config domain.Object) bool {
	return objectMapFromAny(config["swarmRuntime"])["releaseStrategy"] == "continuous"
}

func validateReleaseStrategy(swarm domain.Object) error {
	strategy := stringValue(swarm["releaseStrategy"])
	if strategy != "" && strategy != "maintenance" && strategy != "continuous" {
		return errors.New("APPLICATION_RELEASE_STRATEGY_INVALID")
	}
	readiness := objectMapFromAny(swarm["readiness"])
	if len(readiness) > 0 {
		path := stringValue(readiness["path"])
		parsed, err := url.ParseRequestURI(path)
		if err != nil || !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || parsed.IsAbs() || strings.ContainsAny(path, "\r\n\x00") || !objectOnlyContainsKeys(readiness, "path", "statusCodes") {
			return errors.New("APPLICATION_READINESS_INVALID")
		}
		codes, ok := readiness["statusCodes"].([]any)
		if !ok {
			if values, typed := readiness["statusCodes"].([]int); typed {
				for _, value := range values {
					codes = append(codes, value)
				}
			}
		}
		if len(codes) == 0 {
			return errors.New("APPLICATION_READINESS_INVALID")
		}
		for _, code := range codes {
			if !integerInRange(code, 200, 399) {
				return errors.New("APPLICATION_READINESS_INVALID")
			}
		}
	}
	if strategy == "continuous" && len(readiness) == 0 {
		return errors.New("APPLICATION_READINESS_REQUIRED")
	}
	if value, exists := swarm["coexistenceConfirmed"]; exists {
		if _, ok := value.(bool); !ok {
			return errors.New("APPLICATION_COEXISTENCE_INVALID")
		}
	}
	return nil
}

func generationReadiness(state domain.State, config domain.Object) []runtimeReadinessCheck {
	appID := stringValue(config["applicationId"])
	app := findObject(state.Applications, appID)
	generations := objectMapFromAny(app["deploymentGenerations"])
	checks := []runtimeReadinessCheck{}
	add := func(code, summary string, passed bool) {
		checks = append(checks, runtimeReadinessCheck{Code: code, Summary: summary, Passed: passed, Target: domain.Resource("application", appID, "应用")})
	}
	add("APPLICATION_GENERATION_CLEANUP_REQUIRED", "请先显式清理保留的旧版本", len(objectMapFromAny(generations["previous"])) == 0)
	pending := objectMapFromAny(generations["pending"])
	add("APPLICATION_GENERATION_PENDING", "存在未完成发布，请恢复或清理该发布", len(pending) == 0 || pending["id"] == config["releasePlanId"])
	if !generationRelease(config) {
		return checks
	}
	swarm := objectMapFromAny(config["swarmRuntime"])
	add("APPLICATION_COEXISTENCE_REQUIRED", "请确认新旧版本允许并存且数据迁移向后兼容", swarm["coexistenceConfirmed"] == true)
	add("APPLICATION_READINESS_REQUIRED", "不停机发布需要明确的 HTTP 就绪检查", validateReleaseStrategy(swarm) == nil)
	add("APPLICATION_CONTINUOUS_VOLUME_UNSUPPORTED", "带持久卷的应用需要维护发布", len(objectSlice(swarm["volumes"])) == 0)
	portsOK := true
	for _, svc := range objectSlice(swarm["services"]) {
		for _, p := range configuredServicePorts(swarm, svc) {
			if numberValue(p["publishedPort"]) > 0 || p["protocol"] != "http" {
				portsOK = false
			}
		}
	}
	add("APPLICATION_CONTINUOUS_PORT_UNSUPPORTED", "不停机发布仅支持通过网关访问的 HTTP 端口", portsOK)
	gateway := findObject(state.Servers, stringValue(config["gatewayServerId"]))
	socket := firstNonEmptyString(stringValue(gateway["tinyslbSocket"]), stringValue(serverRuntimeMetrics(gateway)["tinyslbSocket"]))
	add("APPLICATION_TINYSLB_REQUIRED", "请先接管并启用 Tiny SLB 网关", socket != "")
	bound := false
	for _, route := range state.Routes {
		if route["applicationId"] == appID && len(objectMapFromAny(route["lastApplied"])) > 0 {
			bound = true
		}
	}
	add("APPLICATION_ACTIVE_ROUTE_REQUIRED", "不停机切流需要已生效的应用入口", bound)
	return checks
}

func generationServices(swarm domain.Object, id string) []domain.Object {
	services := []domain.Object{}
	for _, raw := range objectSlice(swarm["services"]) {
		svc := cloneObject(raw)
		name := stringValue(svc["serviceName"])
		if len(name) > 40 {
			name = name[:40]
		}
		svc["logicalServiceName"] = firstNonEmptyString(stringValue(raw["logicalServiceName"]), stringValue(raw["serviceName"]))
		svc["serviceName"] = name + "-g-" + routeRevision([]string{id, stringValue(raw["serviceName"]), stringValue(raw["slotKey"])})[:12]
		services = append(services, svc)
	}
	return services
}

func prepareGenerationPlan(state domain.State, plan, config domain.Object) {
	if !generationRelease(config) {
		return
	}
	swarm := objectMapFromAny(objectMapFromAny(plan["buildSnapshot"])["swarmRuntime"])
	app := findObject(state.Applications, stringValue(plan["applicationId"]))
	current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
	previous := objectSlice(current["services"])
	if len(previous) == 0 {
		previous = objectSlice(swarm["services"])
	}
	services := generationServices(swarm, stringValue(plan["id"]))
	plan["generation"] = domain.Object{"id": plan["id"], "phase": "preparing", "services": services, "previousServices": previous}
	plan["gatewayServerId"] = config["gatewayServerId"]
	captureGenerationRouteDeclarations(state, plan)
	swarm["services"] = services
}

func activeGenerationConfig(app, config domain.Object) domain.Object {
	current := objectMapFromAny(objectMapFromAny(app["deploymentGenerations"])["current"])
	services := objectSlice(current["services"])
	if len(services) == 0 {
		return config
	}
	result := cloneObject(config)
	swarm := cloneObject(objectMapFromAny(result["swarmRuntime"]))
	swarm["services"] = services
	result["swarmRuntime"] = swarm
	return result
}

func (r *Runtime) ApplicationGenerations(ctx context.Context, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	app := findObject(state.Applications, id)
	if app == nil {
		return nil, errors.New("APPLICATION_NOT_FOUND")
	}
	result := cloneObject(objectMapFromAny(app["deploymentGenerations"]))
	if result == nil {
		result = domain.Object{}
	}
	result["applicationId"] = id
	if current := objectMapFromAny(result["current"]); len(current) > 0 {
		current = cloneObject(current)
		plan := findObject(state.ReleasePlans, stringValue(current["id"]))
		current["recoveryRequired"] = plan != nil && objectMapFromAny(plan["generation"])["phase"] == "switched" && plan["status"] != "succeeded"
		result["current"] = current
	}
	return result, nil
}
