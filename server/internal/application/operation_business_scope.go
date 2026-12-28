package application

import "github.com/haydardsx/iquji-community-ops/server/internal/domain"

// 从公开业务身份补齐新工作区的定位，不向前端交付任务输入或秘密材料。
func operationBusinessScope(state domain.State, run domain.OperationRun, task *domain.Task, scope *OperationScope) {
	if scope.TargetKind == "gateway_route" {
		scope.PluginID, scope.Navigation = "iquops-tinyslb", "plugins"
		for _, route := range state.GatewayRoutes {
			if route.ID == run.TargetID {
				scope.AssetApplicationID = route.ApplicationID
				scope.ServerIDs = append(scope.ServerIDs, route.ServerID)
				break
			}
		}
		if task != nil {
			scope.InstanceID = stringValue(task.Payload["instanceId"])
			scope.AssetApplicationID = firstNonEmptyString(stringValue(task.Payload["assetApplicationId"]), scope.AssetApplicationID)
		}
		scope.ProjectID = stringValue(findObject(state.ApplicationAssets, scope.AssetApplicationID)["projectId"])
	}
	if scope.TargetKind == "certificate_account" {
		scope.Category, scope.PluginID, scope.Navigation = "domain-certificates", "iquops-cert", "plugins"
	}
	if scope.TargetKind == "domain" {
		scope.DomainID = run.TargetID
	}
	if run.Action == templateInstallAction {
		scope.AssetApplicationID = run.TargetID
		asset := findObject(state.ApplicationAssets, run.TargetID)
		scope.ProjectID = firstNonEmptyString(scope.ProjectID, stringValue(asset["projectId"]))
	}
	if scope.TargetKind == "certificate" {
		scope.CertificateID = run.TargetID
	} else if task != nil && scope.PluginID == "iquops-cert" && task.Action == "invoke_plugin_action" {
		scope.CertificateID = stringValue(objectMapFromAny(task.Payload["arguments"])["certificateId"])
	}
	if scope.CertificateID != "" {
		certificate := findObject(state.Certificates, scope.CertificateID)
		// 负责人可能已转移，实例归属只采用原任务身份，不从当前证书反推旧签发账户。
		resolver := findObject(state.Resolvers, stringValue(certificate["resolverId"]))
		ingress := findObject(state.Ingresses, stringValue(resolver["ingressId"]))
		scope.ServerIDs = append(scope.ServerIDs, objectStringSlice(ingress["serverIds"])...)
		scope.Category, scope.PluginID, scope.Navigation = "domain-certificates", "iquops-cert", "plugins"
	}
	// 服务器维护只标记实际目标；租约涉及的其他服务器不变成操作所属实例。
	if scope.TargetKind == "server" && scope.CertificateID == "" && scope.ApplicationID == "" && scope.TunnelID == "" {
		scope.ServerIDs = []string{run.TargetID}
	}
}
