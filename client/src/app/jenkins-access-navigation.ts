import { bundledWorkspace, bundledWorkspaceId } from "@/features/plugins/workspace-registry";

type Search = {
  pluginId?: string;
  tab?: string;
  section?: string;
  serverId?: string;
  instanceId?: string;
};
type Instance = { id: string; pluginId: string; serverId: string };

export function isLegacyJenkinsPage(search: Search) {
  const kind = bundledWorkspace(search.pluginId)?.kind;
  return (
    (search.tab === "jenkins" &&
      (!search.pluginId || kind === "access" || kind === "deployments")) ||
    (search.section === "jenkins" &&
      (!search.tab || search.tab === "access") &&
      (!search.pluginId || kind === "access"))
  );
}

// 旧入口只迁移所属插件。实例归属不符、失效或同机有多个候选时停止定位。
export function jenkinsAccessDestination<T extends Search>(search: T, instances: Instance[]) {
  if (!isLegacyJenkinsPage(search)) return undefined;
  const pluginId = bundledWorkspaceId("deployments");
  const matches = search.instanceId
    ? instances.filter((item) => item.id === search.instanceId)
    : [];
  if (matches.length > 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const source = matches[0];
  if (search.instanceId && !source) throw Error("AUTOMATION_OBJECT_DELETED");
  const sourcePlugin =
    search.pluginId ||
    (search.tab === "jenkins" && source?.pluginId === pluginId
      ? pluginId
      : bundledWorkspaceId("access"));
  if (
    source &&
    ((search.serverId && search.serverId !== source.serverId) || source.pluginId !== sourcePlugin)
  )
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const serverId = search.serverId || source?.serverId;
  const candidates =
    source?.pluginId === pluginId
      ? [source]
      : instances.filter((item) => item.pluginId === pluginId && item.serverId === serverId);
  if (candidates.length > 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return {
    ...search,
    pluginId,
    tab: "instances",
    section: "jenkins-access",
    serverId,
    instanceId: candidates[0]?.id,
  };
}
