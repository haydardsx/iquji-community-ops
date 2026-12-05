import type { OperationActivityItem } from "./activity";

/** 使用公开归属定位，部署身份与应用资产身份不能互换。定位本身不确认已读。 */
export function operationActivityLocation(item: OperationActivityItem) {
  const scope = item.scope;
  const search: Record<string, string> = { operationId: item.id };
  const serverId = scope.targetKind === "server" ? scope.targetId : scope.serverIds[0];
  if (scope.navigation === "application-templates") return { to: "/application-templates", search };
  if (scope.category === "plugins")
    return { to: "/plugins", search: { ...search, drawer: "packages" } };
  const pluginId = scope.pluginId || (scope.tunnelId ? "iquops-frps" : "");
  if (pluginId) {
    search.pluginId = pluginId;
    if (scope.targetKind === "certificate_account") {
      search.tab = "accounts";
      search.accountId = scope.targetId || "";
    } else if (scope.tunnelId) {
      search.tab = "tunnels";
      search.tunnelId = scope.tunnelId;
    } else if (scope.applicationId) {
      search.deploymentId = scope.applicationId;
      if (scope.assetApplicationId) search.applicationId = scope.assetApplicationId;
      if (scope.projectId) search.projectId = scope.projectId;
      search.tab = pluginId === "iquops-tinyslb" ? "access" : "deployments";
      search.section = pluginId === "iquops-tinyslb" ? "applications" : "source";
    } else if (scope.certificateId || scope.targetKind === "certificate") {
      search.tab = "certificates";
      search.certificateId = scope.certificateId || scope.targetId || "";
      if (scope.domainId) search.domainId = scope.domainId;
    } else if (scope.domainId || scope.targetKind === "domain") {
      search.tab = pluginId === "iquops-tinyslb" ? "access" : "certificates";
      search.section = pluginId === "iquops-tinyslb" ? "redirects" : "certificates";
      search.domainId = scope.domainId || scope.targetId || "";
    } else {
      search.drawer = "install";
      if (serverId) search.serverId = serverId;
      if (scope.instanceId) search.instanceId = scope.instanceId;
      if (pluginId === "iquops-tinyslb" && item.action.includes("traefik_gateway"))
        search.tab = "cluster";
    }
    return { to: "/plugins", search };
  }
  if (scope.navigation === "servers") {
    if (serverId) search.serverId = serverId;
    return { to: "/servers", search };
  }
  if (scope.navigation === "projects") {
    if (scope.projectId) search.projectId = scope.projectId;
    if (scope.assetApplicationId || scope.applicationId)
      search.applicationId = scope.assetApplicationId || scope.applicationId || "";
    return { to: "/projects", search };
  }
  if (scope.navigation === "secrets" || scope.category === "secrets")
    return { to: "/secrets", search };
  if (scope.navigation === "domains") return { to: "/domains", search };
  return { to: "/settings", search };
}

export function isPluginInfrastructureActivity(item: OperationActivityItem) {
  return operationActivityLocation(item).search.drawer === "install";
}
