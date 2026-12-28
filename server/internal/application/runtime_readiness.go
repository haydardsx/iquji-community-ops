package application

import (
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

type runtimeReadinessCheck struct {
	Code    string
	Target  domain.ResourceRef
	Passed  bool
	Summary string
	Details domain.Object
}

func releaseBundleRevision(config domain.Object) int {
	if config["readiness"] != nil || generationRelease(config) {
		return 19
	}
	if configuredRuntimeKind(config) == runtimeKindDocker {
		// 维护发布会复用当前代的容器名称。
		for _, service := range objectSlice(config["services"]) {
			if stringValue(service["dockerGeneration"]) != "" {
				return 19
			}
		}
		return 18
	}
	return 17
}

func buildRuntimeReadiness(state domain.State, serverID, projectID string, config domain.Object, instance domain.Object, plugin runtimeReadinessCheck) []runtimeReadinessCheck {
	checks := serverCapabilityChecks(state, serverID, "BUILD_SERVER", []runtimeCapabilityRequirement{
		{Metric: "ssh", Code: "SSH_UNAVAILABLE", Summary: "构建服务器 SSH 不可用"},
		{Metric: "docker", Code: "DOCKER_UNAVAILABLE", Summary: "构建服务器 Docker 不可用"},
	})
	checks = append(checks, serverProjectScopeChecks(state, serverID, projectID, "BUILD_SERVER_NOT_AVAILABLE_TO_PROJECT")...)
	checks = append(checks, plugin)
	if !plugin.Passed {
		return checks
	}
	server := findObject(state.Servers, serverID)
	if serverRuntimeMetrics(server)["jenkins"] != true || deploymentDriverUnavailable(server, instance, "build") {
		return append(checks, runtimeReadinessCheck{Code: "BUILD_SERVER_JENKINS_UNAVAILABLE", Target: serverResourceRef(server), Summary: "Jenkins 构建器未就绪"})
	}
	if stringValue(objectMapFromAny(config["sourceConfig"])["provider"]) == "git" {
		buildMirror, _ := desiredDockerRegistryMirrorURL(server)
		managerID := stringValue(config["deploymentManagerServerId"])
		managerMirror, _ := desiredDockerRegistryMirrorURL(findObject(state.Servers, managerID))
		if stringValue(objectMapFromAny(config["sourceConfig"])["registryMirrorUrl"]) != "" || buildMirror != "" || managerMirror != "" {
			checks = append(checks, runtimeReadinessCheck{Code: "JENKINS_MIRROR_BUNDLE_REQUIRED", Target: serverResourceRef(server), Passed: jenkinsRuntimeBundleRevision(server) >= 13, Summary: "覆盖拉取镜像源需要 v13 或更高版本的 Jenkins 运行包"})
		}
		if registrySyncConfig(config)["enabled"] == true {
			checks = append(checks, runtimeReadinessCheck{Code: "JENKINS_REGISTRY_SYNC_BUNDLE_REQUIRED", Target: serverResourceRef(server), Passed: jenkinsRuntimeBundleRevision(server) >= 13, Summary: "同步镜像需要 v13 或更高版本的 Jenkins 运行包"})
		}
	}
	revision := releaseBundleRevision(config)
	return append(checks, runtimeReadinessCheck{
		Code:    "JENKINS_APPLICATION_BUNDLE_UPDATE_REQUIRED",
		Target:  serverResourceRef(server),
		Passed:  jenkinsRuntimeBundleRevision(server) >= revision,
		Summary: "请更新构建服务器的 Jenkins 受管运行包后发布",
		Details: domain.Object{"requiredBundleRevision": revision},
	})
}

func deploymentRuntimeReadiness(state domain.State, config domain.Object) []runtimeReadinessCheck {
	checks := generationReadiness(state, config)
	buildServerID := stringValue(config["buildServerId"])
	managerID := stringValue(config["deploymentManagerServerId"])
	application := findObject(state.Applications, stringValue(config["applicationId"]))
	projectID := stringValue(application["projectId"])

	runtimeKind := configuredRuntimeKind(config)
	if !isContainerSource(objectMapFromAny(config["sourceConfig"])) {
		instance, plugin := deploymentInstanceReadiness(state, buildServerID, true)
		checks = append(checks, buildRuntimeReadiness(state, buildServerID, projectID, config, instance, plugin)...)
	}

	services := objectSlice(config["services"])
	if managerID == "" && len(services) > 0 && len(serviceServerIDs(config)) == 0 {
		return append(checks, runtimeReadinessCheck{
			Code: "APPLICATION_DEPLOYMENT_NODE_REQUIRED", Summary: "请在服务配置中选择部署服务器",
			Target: domain.Resource("application", stringValue(config["applicationId"]), "应用"),
		})
	}
	if runtimeKind == runtimeKindDocker {
		checks = append(checks, dockerManagerRuntimeReadiness(state, managerID, projectID)...)
	} else {
		checks = append(checks, managerRuntimeReadiness(state, managerID, projectID)...)
	}
	manager := findObject(state.Servers, managerID)
	if err := validateDeploymentLocation(application, config, deploymentIdentity(state, config)); err != nil {
		checks = append(checks, runtimeReadinessCheck{Code: err.Error(), Target: serverResourceRef(manager), Summary: "请核对原部署管理节点和集群，并刷新应用运行状态"})
	}
	if _, pinned := config["deploymentClusterId"]; pinned {
		current := findObjectBy(state.ApplicationDeploymentConfigs, "applicationId", stringValue(config["applicationId"]))
		if current != nil && current["deploymentManagerServerId"] != config["deploymentManagerServerId"] {
			checks = append(checks, runtimeReadinessCheck{Code: "APPLICATION_DEPLOYMENT_LOCATION_CHANGED", Target: serverResourceRef(manager), Summary: "应用已更换部署管理节点，请重新创建发布计划"})
		}
	}

	if len(services) == 0 {
		checks = append(checks, runtimeReadinessCheck{
			Code:    "APPLICATION_SERVICE_CONFIG_INVALID",
			Target:  domain.Resource("application", stringValue(config["applicationId"]), "application"),
			Passed:  false,
			Summary: "请至少配置一个服务",
		})
	}
	seenServers := map[string]bool{}
	for _, service := range services {
		serverID := stringValue(service["serverId"])
		if serverID == "" {
			checks = append(checks, runtimeReadinessCheck{Code: "APPLICATION_DEPLOYMENT_NODE_REQUIRED", Target: domain.Resource("application", stringValue(config["applicationId"]), "应用"), Summary: "请在服务配置中选择部署服务器", Details: domain.Object{"slotKey": service["slotKey"]}})
			continue
		}
		if seenServers[serverID] {
			continue
		}
		seenServers[serverID] = true
		_, plugin := deploymentInstanceReadiness(state, serverID, false)
		checks = append(checks, plugin)
		if runtimeKind == runtimeKindDocker {
			checks = append(checks, dockerRuntimeServerReadiness(state, serverID, managerID, projectID)...)
		} else {
			checks = append(checks, deploymentServerReadiness(state, serverID, managerID, projectID)...)
		}
	}
	return checks
}

func dockerManagerRuntimeReadiness(state domain.State, serverID, projectID string) []runtimeReadinessCheck {
	return dockerRuntimeServerReadiness(state, serverID, serverID, projectID)
}

func dockerRuntimeServerReadiness(state domain.State, serverID, managerID, projectID string) []runtimeReadinessCheck {
	checks := serverCapabilityChecks(state, serverID, "DEPLOYMENT_MANAGER", []runtimeCapabilityRequirement{
		{Metric: "ssh", Code: "SSH_UNAVAILABLE", Summary: "部署服务器 SSH 不可用"},
		{Metric: "docker", Code: "DOCKER_UNAVAILABLE", Summary: "部署服务器 Docker 不可用"},
	})
	checks = append(checks, serverProjectScopeChecks(state, serverID, projectID, "DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT")...)
	if serverID != "" && managerID != "" && serverID != managerID {
		checks = append(checks, runtimeReadinessCheck{Code: "APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED", Target: serverResourceRef(findObject(state.Servers, serverID)), Summary: "单机 Docker 部署的所有服务需要运行在所选服务器上"})
	}
	return checks
}

func serverProjectScopeChecks(state domain.State, serverID string, projectID string, code string) []runtimeReadinessCheck {
	server := findObject(state.Servers, serverID)
	if server == nil || serverID == "" || projectID == "" {
		return nil
	}
	return []runtimeReadinessCheck{{
		Code:    code,
		Target:  serverResourceRef(server),
		Passed:  serverAvailableToProject(server, projectID),
		Summary: "服务器需要属于当前应用的项目可用范围",
		Details: domain.Object{"projectId": projectID},
	}}
}

type runtimeCapabilityRequirement struct {
	Metric  string
	Code    string
	Summary string
}

func serverCapabilityChecks(state domain.State, serverID string, prefix string, requirements []runtimeCapabilityRequirement) []runtimeReadinessCheck {
	roleName := firstNonEmptyString(map[string]string{"BUILD_SERVER": "构建服务器", "DEPLOYMENT_MANAGER": "部署管理节点", "GATEWAY_SERVER": "网关服务器", "DEPLOYMENT_SERVER": "部署服务器"}[prefix], "服务器")
	if serverID == "" {
		return []runtimeReadinessCheck{{
			Code:    prefix + "_REQUIRED",
			Target:  domain.Resource("server", prefix, strings.ToLower(strings.ReplaceAll(prefix, "_", " "))),
			Passed:  false,
			Summary: "请选择" + roleName,
		}}
	}
	server := findObject(state.Servers, serverID)
	if server == nil {
		return []runtimeReadinessCheck{{
			Code:    prefix + "_NOT_FOUND",
			Target:  domain.Resource("server", serverID, serverID),
			Passed:  false,
			Summary: roleName + "不存在，请重新选择",
		}}
	}
	metrics := serverRuntimeMetrics(server)
	checks := make([]runtimeReadinessCheck, 0, len(requirements)+1)
	checks = append(checks, runtimeReadinessCheck{
		Code:    prefix + "_SELECTED",
		Target:  serverResourceRef(server),
		Passed:  true,
		Summary: strings.ToLower(strings.ReplaceAll(prefix, "_", " ")) + " is selected",
		Details: domain.Object{"serverId": serverID},
	})
	for _, requirement := range requirements {
		checks = append(checks, runtimeReadinessCheck{
			Code:    prefix + "_" + requirement.Code,
			Target:  serverResourceRef(server),
			Passed:  metrics[requirement.Metric] == true,
			Summary: requirement.Summary,
			Details: domain.Object{"capability": requirement.Metric},
		})
	}
	return checks
}

func addRuntimeReadinessChecks(builder *domain.CheckReportBuilder, checks []runtimeReadinessCheck, phase string) {
	for _, check := range checks {
		outcome := domain.CheckOutcomeFailed
		severity := domain.CheckSeverityDanger
		if check.Passed {
			outcome = domain.CheckOutcomePassed
			severity = domain.CheckSeverityInfo
		}
		builder.Check(check.Code, "runtime", phase, check.Target, outcome, severity, !check.Passed, check.Summary, check.Details)
	}
}

func runtimeReadinessAllPassed(checks []runtimeReadinessCheck) bool {
	for _, check := range checks {
		if !check.Passed {
			return false
		}
	}
	return true
}

func serverRuntimeMetrics(server domain.Object) domain.Object {
	if server == nil {
		return domain.Object{}
	}
	health := objectMapFromAny(server["health"])
	return objectMapFromAny(health["metrics"])
}

func serverResourceRef(server domain.Object) domain.ResourceRef {
	return domain.Resource(
		"server",
		stringValue(server["id"]),
		firstNonEmptyString(stringValue(server["name"]), stringValue(server["id"])),
	)
}
