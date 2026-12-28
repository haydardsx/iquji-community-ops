package application

import (
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
	"github.com/haydardsx/iquji-community-ops/server/internal/plugins"
)

// 旧命令没有包快照，只能绑定原处理器的公开能力。外部插件使用自己的操作声明。
var legacyTaskCapability = map[domain.TaskAction]string{
	domain.TaskActionInstallMonitoringAgent: "host-monitoring",
	domain.TaskActionRebindMonitoringAgent:  "host-monitoring",
	domain.TaskActionInstallFrps:            "tunnel-server",
	domain.TaskActionStartFrpTunnel:         "tunnel-server",
	domain.TaskActionVerifyCertificate:      "certificate-http01",
	certificateHandoverAction:               "certificate-http01",
	"save_certificate_account":              "certificate-http01",
	"apply_gateway_route":                   "gateway",
	"delete_gateway_route":                  "gateway",
	applyDomainRedirect:                     "gateway",
	domain.TaskActionInstallTraefikGateway:  "gateway",
	domain.TaskActionInstallJenkins:         "jenkins-build",
	domain.TaskActionBindJenkinsAccess:      "jenkins-build",
	domain.TaskActionRequestJenkinsRelease:  "jenkins-build",
	domain.TaskActionDeployApplication:      "application-deployment",
	releaseGenerationRecover:                "application-deployment",
	"start_application":                     "application-deployment",
	"restart_application":                   "application-deployment",
	"adopt_server_deployment":               "application-deployment",
}

var legacyCapabilityOwner, bundledPluginIDs = func() (map[string]string, map[string]bool) {
	owners := map[string]string{}
	ids := map[string]bool{}
	for _, manifest := range plugins.Builtins() {
		ids[manifest.ID] = true
		for _, capability := range manifest.Capabilities {
			owners[capability] = manifest.ID
		}
	}
	return owners, ids
}()

func legacyCapabilityEnabled(state domain.State, capability string) bool {
	id := legacyCapabilityOwner[capability]
	return id != "" && state.PluginChoices[id] == ""
}

// 停用后拒绝新业务，已明确请求的停止、释放与清理仍由原入口按原权限检查。
func legacyPluginTaskGuard(state domain.State, task domain.Task) error {
	capability := legacyTaskCapability[domain.TaskAction(task.Action)]
	if capability == "" {
		return nil
	}
	if !legacyCapabilityEnabled(state, capability) {
		return errors.New("PLUGIN_PACKAGE_NOT_FOUND")
	}
	switch domain.TaskAction(task.Action) {
	case domain.TaskActionInstallMonitoringAgent:
		return monitoringAgentRemovalGuard(state, task.TargetID)
	case domain.TaskActionVerifyCertificate:
		certificate := findObject(state.Certificates, task.TargetID)
		owner := stringValue(certificate["signingPluginInstanceId"])
		if stringValue(task.Payload["signingPluginInstanceId"]) != owner {
			return errors.New("CERTIFICATE_PLUGIN_INSTANCE_MISMATCH")
		}
		if owner == "" {
			return errors.New("CERTIFICATE_PLUGIN_INSTANCE_INVALID")
		}
		if err := certificateRequestPermission(state, certificate); err != nil {
			return err
		}
		return validateCertificateHTTP01GatewayPreflight(state, certificate)
	}
	return nil
}

func pluginRequiresApproval(instance domain.Object) bool {
	return instance["status"] == "unverified" || instance["requiresReauthorization"] == true
}

// 授权和目标在排队时冻结。不能因等待期间的重新配置而读到其他资产或恢复旧权限。
func pluginGrantRevision(instance domain.Object) string {
	return routeRevision(domain.Object{
		"instanceId": instance["id"], "pluginId": instance["pluginId"], "serverId": instance["serverId"],
		"packageId": instance["packageId"], "version": instance["version"], "config": instance["config"],
		"permissions": instance["permissions"], "hostBindings": instance["hostBindings"],
		"requiresReauthorization": pluginRequiresApproval(instance),
	})
}
