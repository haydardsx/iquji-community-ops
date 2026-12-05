type Search = {
  pluginId?: string;
  tab?: string;
  section?: string;
  serverId?: string;
  instanceId?: string;
};
type Instance = { id: string; pluginId: string; serverId: string };

export function isLegacyJenkinsPage(search: Search) {
  return (
    ((!search.pluginId || search.pluginId === "iquops-tinyslb") &&
      (search.tab === "jenkins" || search.section === "jenkins")) ||
    (search.pluginId === "iquops-deploy" && search.tab === "jenkins")
  );
}

// 旧入口只迁移所属插件，保留服务器身份；实例归属不符或失效时不跳到其他目标。
export function jenkinsAccessDestination<T extends Search>(search: T, instances: Instance[]) {
  if (!isLegacyJenkinsPage(search)) return undefined;
  const source = search.instanceId
    ? instances.find((item) => item.id === search.instanceId)
    : undefined;
  if (search.instanceId && !source) throw Error("AUTOMATION_OBJECT_DELETED");
  if (
    source &&
    ((search.serverId && search.serverId !== source.serverId) ||
      source.pluginId !== (search.pluginId || "iquops-tinyslb"))
  )
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const serverId = search.serverId || source?.serverId;
  const target =
    source?.pluginId === "iquops-deploy"
      ? source
      : instances.find((item) => item.pluginId === "iquops-deploy" && item.serverId === serverId);
  return {
    ...search,
    pluginId: "iquops-deploy",
    tab: "instances",
    section: "jenkins-access",
    serverId,
    instanceId: target?.id,
  };
}
