package application

import (
	"context"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (r *Runtime) ApplicationDeploymentEligibility(ctx context.Context, applicationID, phase, runtimeKind, managerID string) (domain.Object, error) {
	if err := validateRuntimeKind(domain.Object{"runtimeKind": runtimeKind}); err != nil {
		return nil, err
	}
	switch phase {
	case "build", "service":
		if managerID != "" {
			return nil, errors.New("APPLICATION_DEPLOYMENT_CONFIG_INVALID")
		}
	case "swarm":
		if runtimeKind != runtimeKindSwarm {
			return nil, errors.New("APPLICATION_RUNTIME_KIND_INVALID")
		}
	default:
		return nil, errors.New("APPLICATION_DEPLOYMENT_CONFIG_INVALID")
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	application := findObject(state.Applications, applicationID)
	if application == nil {
		return nil, errors.New("APPLICATION_NOT_FOUND")
	}
	projectID := stringValue(application["projectId"])
	cluster := ""
	if managerID != "" {
		manager := findObject(state.Servers, managerID)
		if manager == nil || !serverAvailableToProject(manager, projectID) {
			return nil, errors.New("DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT")
		}
		cluster = stringValue(serverRuntimeMetrics(manager)["swarmClusterId"])
	}
	servers := []domain.Object{}
	for _, server := range state.Servers {
		if serverAvailableToProject(server, projectID) {
			servers = append(servers, deploymentServerEligibility(state, projectID, server, phase, runtimeKind, managerID))
		}
	}
	return domain.Object{"deploymentManagerServerId": managerID, "deploymentClusterId": cluster, "servers": servers}, nil
}

// 构建、服务只检查各自需要的能力。管理节点未选定时单独检查各候选节点的管理角色。
func deploymentServerEligibility(state domain.State, projectID string, server domain.Object, phase, kind, managerID string) domain.Object {
	id := stringValue(server["id"])
	metrics := serverRuntimeMetrics(server)
	instance, plugin := deploymentInstanceReadiness(state, id, phase == "build")
	checks := []runtimeReadinessCheck{}
	switch phase {
	case "build":
		checks = buildRuntimeReadiness(state, id, projectID, domain.Object{"runtimeKind": kind}, instance, plugin)
	case "service":
		checks = append(dockerRuntimeServerReadiness(state, id, id, projectID), plugin)
	case "swarm":
		checks = append(checks, plugin)
		if managerID == "" || managerID == id {
			checks = append(checks, managerRuntimeReadiness(state, id, projectID)...)
		} else {
			checks = append(checks, deploymentServerReadiness(state, id, managerID, projectID)...)
		}
	}
	reasons := []domain.Object{}
	for _, check := range checks {
		if !check.Passed {
			reasons = append(reasons, domain.Object{"code": check.Code, "message": check.Summary})
		}
	}
	item := domain.Object{"serverId": id, "eligible": len(reasons) == 0, "reasons": reasons, "clusterId": stringValue(metrics["swarmClusterId"]), "role": stringValue(metrics["swarmRole"])}
	if instance != nil {
		item["instanceId"] = stringValue(instance["id"])
	}
	switch {
	case len(reasons) == 0:
	case metrics["ssh"] != true:
		item["action"] = "probe"
	case metrics["docker"] != true:
		item["action"], item["installed"] = "docker", metrics["dockerStatus"] == "unavailable"
	case plugin.Code == "DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED":
		item["action"], item["installed"] = "build", false
	case !plugin.Passed:
		item["action"], item["installed"] = "instance", instance != nil
	case phase == "build":
		item["action"], item["installed"] = "build", metrics["jenkinsStatus"] != "missing"
	case phase == "swarm":
		item["action"] = "swarm"
	}
	return item
}

// 在保存事务中只复核本次选择。服务保存无须 Swarm 就绪，发布前另行复核集群身份。
func validateDeploymentSelection(state domain.State, application, config, input domain.Object) error {
	projectID := stringValue(application["projectId"])
	kind := configuredRuntimeKind(config)
	validate := func(id, phase string) error {
		server := findObject(state.Servers, id)
		if server == nil || !serverAvailableToProject(server, projectID) {
			return errors.New("APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT")
		}
		item := deploymentServerEligibility(state, projectID, server, phase, kind, "")
		if reasons := objectSlice(item["reasons"]); len(reasons) > 0 {
			return errors.New(stringValue(reasons[0]["code"]))
		}
		return nil
	}
	_, sourceChanged := input["sourceConfig"]
	_, buildChanged := input["buildServerId"]
	if buildChanged || sourceChanged && objectMapFromAny(config["sourceConfig"])["provider"] == "git" {
		if buildID := stringValue(config["buildServerId"]); buildID != "" {
			if err := validate(buildID, "build"); err != nil {
				return err
			}
		} else if objectMapFromAny(config["sourceConfig"])["provider"] == "git" {
			return errors.New("BUILD_SERVER_REQUIRED")
		}
	}
	if _, changed := input["services"]; changed {
		services := objectSlice(config["services"])
		if len(services) == 0 {
			return errors.New("APPLICATION_SERVICE_CONFIG_INVALID")
		}
		for _, service := range services {
			if stringValue(service["serverId"]) == "" {
				return errors.New("APPLICATION_DEPLOYMENT_NODE_REQUIRED")
			}
		}
		for _, id := range serviceServerIDs(config) {
			if err := validate(id, "service"); err != nil {
				return err
			}
		}
	}
	if _, changed := input["deploymentManagerServerId"]; changed {
		if manager := stringValue(config["deploymentManagerServerId"]); manager != "" {
			return validate(manager, "service")
		}
	}
	return nil
}

func managerRuntimeReadiness(state domain.State, managerID, projectID string) []runtimeReadinessCheck {
	checks := serverCapabilityChecks(state, managerID, "DEPLOYMENT_MANAGER", []runtimeCapabilityRequirement{
		{Metric: "ssh", Code: "SSH_UNAVAILABLE", Summary: "部署管理节点 SSH 不可用"},
		{Metric: "docker", Code: "DOCKER_UNAVAILABLE", Summary: "部署管理节点 Docker 不可用"},
		{Metric: "swarm", Code: "SWARM_MANAGER_REQUIRED", Summary: "部署管理节点 Swarm 未就绪"},
	})
	checks = append(checks, serverProjectScopeChecks(state, managerID, projectID, "DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT")...)
	manager := findObject(state.Servers, managerID)
	if manager == nil {
		return checks
	}
	metrics := serverRuntimeMetrics(manager)
	checks = append(checks, runtimeReadinessCheck{
		Code: "DEPLOYMENT_MANAGER_ROLE_REQUIRED", Target: serverResourceRef(manager),
		Passed:  metrics["swarm"] == true && metrics["swarmRole"] == "manager",
		Summary: "部署管理节点需要处于 active 状态的 Swarm Manager", Details: domain.Object{"swarmRole": metrics["swarmRole"]},
	})
	return append(checks, swarmIdentityReadiness(manager))
}

func deploymentServerReadiness(state domain.State, serverID, managerID, projectID string) []runtimeReadinessCheck {
	checks := serverCapabilityChecks(state, serverID, "DEPLOYMENT_SERVER", []runtimeCapabilityRequirement{
		{Metric: "ssh", Code: "SSH_UNAVAILABLE", Summary: "部署服务器 SSH 不可用"},
		{Metric: "docker", Code: "DOCKER_UNAVAILABLE", Summary: "部署服务器 Docker 不可用"},
	})
	checks = append(checks, serverProjectScopeChecks(state, serverID, projectID, "DEPLOYMENT_SERVER_NOT_AVAILABLE_TO_PROJECT")...)
	server := findObject(state.Servers, serverID)
	if server == nil {
		return checks
	}
	checks = append(checks, swarmIdentityReadiness(server))
	manager := findObject(state.Servers, managerID)
	metrics, managerMetrics := serverRuntimeMetrics(server), serverRuntimeMetrics(manager)
	// 两端身份均已核验后才比较，避免把未安装或暂时失联误报为异群。
	if swarmIdentityReadinessCode(metrics) != "" || swarmIdentityReadinessCode(managerMetrics) != "" {
		return checks
	}
	clusterID, managerCluster := stringValue(metrics["swarmClusterId"]), stringValue(managerMetrics["swarmClusterId"])
	return append(checks, runtimeReadinessCheck{
		Code: "SWARM_CLUSTER_MISMATCH", Target: serverResourceRef(server), Passed: clusterID == managerCluster,
		Summary: "部署服务器与部署管理节点需要属于同一个 Swarm 集群",
		Details: domain.Object{"deploymentManagerServerId": managerID, "deploymentManagerServerName": firstNonEmptyString(stringValue(manager["name"]), managerID), "deploymentClusterId": managerCluster, "serverClusterId": clusterID},
	})
}

func swarmIdentityReadiness(server domain.Object) runtimeReadinessCheck {
	metrics := serverRuntimeMetrics(server)
	code := swarmIdentityReadinessCode(metrics)
	passed := code == ""
	if passed {
		code = "SWARM_CLUSTER_VERIFIED"
	}
	summaries := map[string]string{
		"SWARM_CLUSTER_VERIFIED":               "Swarm 集群归属已核验",
		"SWARM_NOT_INITIALIZED":                "服务器尚未加入 Swarm 集群",
		"SWARM_CLUSTER_UNVERIFIED":             "Swarm 集群归属待核验，请关联 Manager 并刷新探测",
		"SWARM_MANAGER_SSH_UNAVAILABLE":        "Swarm Manager 暂时无法连接，请恢复 SSH 后重新探测",
		"SWARM_MANAGER_NOT_READY":              "关联的 Swarm Manager 未就绪",
		"SWARM_MANAGER_CLUSTER_ID_UNAVAILABLE": "Swarm Manager 的集群身份待核验",
		"SWARM_WORKER_IDENTITY_REQUIRED":       "Swarm Worker 的节点身份待核验",
		"SWARM_CLUSTER_MISMATCH":               "服务器与关联的 Swarm Manager 属于不同集群",
		"SWARM_PROBE_FAILED":                   "Swarm 探测失败，请恢复连接后重新探测",
		"SWARM_MANAGER_ENDPOINT_UNAVAILABLE":   "节点无法访问 Manager 控制端点，请检查节点间路由、防火墙和安全组",
		"SWARM_JOIN_PENDING":                   "节点仍在后台加入 Swarm，请等待或检查加入诊断",
		"SWARM_NODE_ERROR":                     "Swarm 节点处于错误状态，请检查加入诊断",
		"SWARM_NODE_LOCKED":                    "Swarm 节点已锁定，请先解锁后重新探测",
		"SWARM_JOIN_TOKEN_REJECTED":            "Swarm 加入令牌被拒绝，请检查目标集群后重试",
		"SWARM_JOIN_CERTIFICATE_FAILED":        "Swarm 加入证书验证失败，请检查节点时间与集群证书",
		"SWARM_ADVERTISE_ADDRESS_INVALID":      "节点通告 IP 无效，请检查本节点网络配置",
		"DEPLOYMENT_SERVER_SWARM_UNAVAILABLE":  "服务器 Swarm 未就绪",
	}
	return runtimeReadinessCheck{
		Code: code, Passed: passed, Target: serverResourceRef(server), Summary: firstNonEmptyString(summaries[code], code),
		Details: domain.Object{"verificationStatus": metrics["swarmVerificationStatus"], "serverClusterId": metrics["swarmClusterId"]},
	}
}
