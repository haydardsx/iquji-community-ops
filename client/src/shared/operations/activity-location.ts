import { bundledWorkspaces } from "@/features/plugins/workspace-registry";
import type { OperationActivityItem } from "./activity";

/** 使用公开归属定位，部署身份与应用资产身份不能互换。定位本身不确认已读。 */
export function operationActivityLocation(item: OperationActivityItem) {
  const scope = item.scope;
  const search: Record<string, string> = { operationId: item.id };
  const serverId = scope.targetKind === "server" ? scope.targetId : scope.serverIds[0];
  if (scope.navigation === "application-templates") return { to: "/application-templates", search };
  if (scope.category === "plugins")
    return { to: "/plugins", search: { ...search, drawer: "packages" } };
  const pluginId =
    scope.pluginId ||
    (scope.tunnelId ? bundledWorkspaces.find((item) => item.kind === "tunnels")?.id : "");
  if (pluginId) {
    search.pluginId = pluginId;
    const workspace = bundledWorkspaces.find((item) => item.id === pluginId);
    if (!workspace) {
      search.tab = "extension";
      if (scope.instanceId) search.instanceId = scope.instanceId;
      if (serverId) search.serverId = serverId;
      return { to: "/plugins", search };
    }
    if (scope.targetKind === "certificate_account") {
      search.tab = "accounts";
      search.accountId = scope.targetId || "";
    } else if (
      workspace.kind === "access" &&
      (scope.targetKind === "gateway_route" || item.targetKind === "gateway_route")
    ) {
      search.tab = "access";
      search.section = "applications";
      search.routeId = scope.targetId || item.targetId;
      if (serverId) search.serverId = serverId;
    } else if (scope.tunnelId) {
      if (serverId) search.serverId = serverId;
      search.tab = "tunnels";
      search.tunnelId = scope.tunnelId;
    } else if (scope.applicationId && workspace.kind === "deployments") {
      search.deploymentId = scope.applicationId;
      if (scope.assetApplicationId) search.applicationId = scope.assetApplicationId;
      if (scope.projectId) search.projectId = scope.projectId;
      search.tab = "deployments";
      search.section = "source";
    } else if (scope.certificateId || scope.targetKind === "certificate") {
      if (serverId) search.serverId = serverId;
      search.tab = "certificates";
      search.certificateId = scope.certificateId || scope.targetId || "";
      if (scope.domainId) search.domainId = scope.domainId;
    } else if (scope.domainId || scope.targetKind === "domain") {
      if (serverId) search.serverId = serverId;
      search.tab = workspace?.kind === "access" ? "access" : "certificates";
      search.section = workspace?.kind === "access" ? "redirects" : "certificates";
      search.domainId = scope.domainId || scope.targetId || "";
    } else {
      search.tab = workspace.tabs[0];
      if (serverId) search.serverId = serverId;
      if (scope.instanceId) search.instanceId = scope.instanceId;
    }
    return { to: "/plugins", search };
  }
  if (scope.navigation === "servers" && scope.section === "server-runtime")
    return {
      to: "/servers",
      search: {
        ...search,
        tab: "runtime",
        resource:
          item.action.includes("swarm") || item.action === "rebuild_docker_swarm"
            ? "swarm"
            : "docker",
        serverId: serverId ?? "",
      },
    };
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
  const scope = item.scope;
  return (
    operationActivityLocation(item).search.drawer === "install" ||
    Boolean(
      scope.instanceId &&
        scope.pluginId &&
        scope.targetKind === "server" &&
        !scope.certificateId &&
        item.targetKind !== "certificate",
    )
  );
}
