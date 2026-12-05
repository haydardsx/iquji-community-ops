package application

import (
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 页面迁移只调整可见归属，原始业务身份和日志筛选条件保持稳定。
func pluginOperationScope(state domain.State, run domain.OperationRun, task *domain.Task, scope *OperationScope) {
	if task != nil {
		scope.InstanceID = stringValue(task.Payload["instanceId"])
		// 接管旧任务保存的是原证书实例身份，只兼容查询，不反推当前负责人或改写任务。
		if run.Action == string(certificateHandoverAction) && scope.InstanceID == "" {
			scope.InstanceID = stringValue(task.Payload["pluginInstanceId"])
		}
		if instance := findObject(state.PluginInstances, scope.InstanceID); instance != nil {
			scope.PluginID = stringValue(instance["pluginId"])
		}
		if scope.PluginID == "" {
			scope.PluginID = stringValue(task.Payload["pluginId"])
			if scope.PluginID == "" {
				pkg := objectMapFromAny(task.Payload["packageSnapshot"])
				if len(pkg) == 0 {
					pkg = pluginPackage(state, stringValue(task.Payload["packageId"]))
				}
				scope.PluginID = stringValue(objectMapFromAny(pkg["manifest"])["id"])
			}
		}
	}
	switch {
	case scope.TargetKind == "server" && (strings.Contains(run.Action, "docker_engine") || strings.Contains(run.Action, "docker_swarm")):
		scope.PluginID, scope.InstanceID, scope.Navigation = "", "", "servers"
	case scope.Section == "application-routes":
		scope.PluginID = "iquops-tinyslb"
	case scope.TunnelID != "":
		scope.PluginID = "iquops-frps"
	case scope.TargetKind == "certificate" || scope.TargetKind == "resolver" || scope.TargetKind == "ingress":
		scope.PluginID = "iquops-cert"
	case run.Action == string(certificateHandoverAction):
		scope.PluginID = "iquops-cert"
	case strings.Contains(run.Action, "domain_redirect"):
		scope.PluginID = "iquops-tinyslb"
	case strings.Contains(run.Action, "traefik_gateway"):
		scope.PluginID = "iquops-tinyslb"
	case strings.Contains(run.Action, "frps"):
		scope.PluginID = "iquops-frps"
	case strings.Contains(run.Action, "monitoring_agent"):
		scope.PluginID = "iquops-health"
	case strings.Contains(run.Action, "jenkins_access") || run.Action == "install_jenkins" || run.Action == "uninstall_jenkins" || scope.ApplicationID != "":
		scope.PluginID = "iquops-deploy"
	}
	if scope.PluginID != "" {
		scope.Navigation = "plugins"
	}
	if run.TargetKind == "plugin_package" {
		scope.Navigation, scope.Category = "plugins", "plugins"
	}
	if run.Action == templateInstallAction {
		scope.Navigation, scope.Category, scope.PluginID = "application-templates", "application-templates", ""
	}
}
