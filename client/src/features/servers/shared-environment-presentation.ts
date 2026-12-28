import type { PluginInstance } from "@/contracts/plugins";
import type {
  SharedEnvironmentResource,
  SharedEnvironmentUser,
} from "@/contracts/shared-environment";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import type { TranslateFn } from "@/shared/i18n";

export type EnvironmentCapability = SharedEnvironmentResource["capability"];
export type EnvironmentStatus = SharedEnvironmentResource["status"] | "version_conflict";

export function environmentName(resource: SharedEnvironmentResource, t: TranslateFn) {
  return t(
    resource.scope === "cluster" ? "environmentOverview.swarm" : "environmentOverview.docker",
  );
}

/** 初装或入群需要独立记录，管理状态和当前使用者都不能证明来源。 */
export function environmentSource(resource: SharedEnvironmentResource, t: TranslateFn) {
  const cluster = resource.scope === "cluster";
  if (resource.status === "missing")
    return t(cluster ? "environmentOverview.clusterNone" : "environmentOverview.sourceNone");
  const source = resource.installationSource;
  switch (source?.kind) {
    case "ops":
      return t("environmentOverview.sourceOps");
    case "plugin":
      return source.pluginName
        ? t("environmentOverview.sourcePlugin", { name: source.pluginName })
        : t("environmentOverview.sourcePluginUnknown");
    case "swarm-init":
      return t("environmentOverview.sourceInit");
    case "swarm-join":
      return t("environmentOverview.sourceJoin");
    default:
      return t(
        cluster ? "environmentOverview.clusterUnknown" : "environmentOverview.sourceUnknown",
      );
  }
}

export function environmentStatus(status: EnvironmentStatus, cluster: boolean, t: TranslateFn) {
  return {
    label: t(
      status === "missing"
        ? cluster
          ? "environmentOverview.notConfigured"
          : "environmentOverview.notInstalled"
        : `environmentOverview.${status}`,
    ),
    tone:
      status === "ready"
        ? ("success" as const)
        : status === "unavailable" || status === "version_conflict"
          ? ("warning" as const)
          : ("neutral" as const),
  };
}

/** 共享环境未被业务使用时，未初始化的可选集群不构成服务器故障。 */
export function environmentSummaryStatus(
  resources: SharedEnvironmentResource[],
  requirements?: PluginInstance["sharedDependencies"],
): EnvironmentStatus {
  const used = resources.filter(
    (resource) => resource.users.length || resource.capability === "container.runtime",
  );
  const states = requirements?.length
    ? requirements.map((item) => item.status)
    : used.map((item) => item.status);
  for (const state of ["version_conflict", "unavailable", "missing", "unknown"] as const)
    if (states.includes(state)) return state;
  return states.length ? "ready" : "unknown";
}

/** 同一个业务对象使用多个资源时只列一次；引用原始标识仅在技术详情中展示。 */
export function environmentUsers(users: SharedEnvironmentUser[], t: TranslateFn) {
  const groups = new Map<
    string,
    { label: string; count: number; kind: SharedEnvironmentUser["kind"]; id: string }
  >();
  for (const user of users) {
    const key =
      user.kind === "plugin" ? `plugin:${user.pluginId || user.id}` : `resource:${user.id}`;
    const previous = groups.get(key);
    if (previous) previous.count += 1;
    else
      groups.set(key, {
        label:
          user.kind === "plugin" && user.pluginId
            ? pluginDisplayName({ id: user.pluginId, name: user.name }, t)
            : user.name,
        count: 1,
        kind: user.kind,
        id: key,
      });
  }
  return [...groups.values()];
}
