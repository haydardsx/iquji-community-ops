package application

import "github.com/haydardsx/iquji-community-ops/server/internal/domain"

// IsOperationSection 限定可查询的业务区域，避免拼写错误退回全域日志。
func IsOperationSection(section string) bool {
	switch section {
	case "", "server-runtime", "application-routes":
		return true
	default:
		return false
	}
}

func operationSection(targetKind, action string) string {
	switch targetKind {
	case "route":
		return "application-routes"
	case "server":
		switch domain.TaskAction(action) {
		case domain.TaskActionInstallDockerEngine, domain.TaskActionUninstallDockerEngine, domain.TaskActionInstallDockerSwarm, domain.TaskActionUninstallDockerSwarm,
			domain.TaskActionReconfigureDockerSwarm, domain.TaskActionRebuildDockerSwarm, domain.TaskActionRecoverDockerSwarmRebuild,
			"adopt_server_deployment", domain.TaskActionInstallTraefikGateway, domain.TaskActionUninstallTraefikGateway, domain.TaskActionInstallFrps, domain.TaskActionUninstallFrps, domain.TaskActionInstallJenkins, domain.TaskActionUninstallJenkins, domain.TaskActionBindJenkinsAccess, domain.TaskActionUnbindJenkinsAccess,
			domain.TaskActionInstallMonitoringAgent, domain.TaskActionUninstallMonitoringAgent, domain.TaskActionRebindMonitoringAgent:
			return "server-runtime"
		}
	}
	return ""
}

// 可达性只决定导航提示；历史与跟踪仍保留资源删除前的真实运行记录。
func operationScopeReachable(state domain.State, scope OperationScope, action string) bool {
	if scope.TargetKind == "certificate_account" {
		return findObject(state.CertificateAccounts, scope.TargetID) != nil
	}
	if action == templateInstallAction {
		return findObject(state.ApplicationAssets, scope.TargetID) != nil
	}
	if scope.Category == "plugins" {
		return true
	}
	if scope.CertificateID != "" {
		return findObject(state.Certificates, scope.CertificateID) != nil
	}
	if scope.DomainID != "" {
		return findObject(state.Domains, scope.DomainID) != nil
	}
	if scope.PluginID != "" {
		if scope.ApplicationID != "" {
			return findObject(state.Applications, scope.ApplicationID) != nil
		}
		if scope.TunnelID != "" {
			return domain.FindFrpTunnel(state.FrpTunnels, scope.TunnelID) != nil
		}
		if scope.TargetKind == "resolver" || scope.TargetKind == "ingress" {
			// 旧独立编辑页已移除，不能把共享账户/入口的历史分配给任意关联证书。
			return false
		}
		if !operationPluginSelectable(state, scope.PluginID) {
			return false
		}
		for _, id := range scope.ServerIDs {
			if findObject(state.Servers, id) != nil {
				return true
			}
		}
		return false
	}
	if scope.Category == "secrets" || scope.Category == "domain-certificates" {
		return true
	}
	switch scope.Section {
	case "server-runtime":
		for _, id := range scope.ServerIDs {
			if findObject(state.Servers, id) != nil {
				return true
			}
		}
		return false
	case "application-routes":
		return scope.ApplicationID != "" && findObject(state.Applications, scope.ApplicationID) != nil
	}
	if scope.ApplicationID != "" {
		return findObject(state.Applications, scope.ApplicationID) != nil
	}
	if scope.TunnelID != "" {
		return domain.FindFrpTunnel(state.FrpTunnels, scope.TunnelID) != nil
	}
	return false
}

func operationPluginSelectable(state domain.State, pluginID string) bool {
	for _, packages := range [][]domain.Object{builtinPackages(), state.PluginPackages} {
		for _, pkg := range packages {
			if objectMapFromAny(pkg["manifest"])["id"] == pluginID {
				return true
			}
		}
	}
	return false
}
