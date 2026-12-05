import type { DeploymentEligibility, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { swarmIdentityVerified } from "@/features/servers/swarm-connection";

export function managerOptions(servers: Server[], t: (key: any) => string) {
  return [
    { label: t("projects.serverNone"), value: "", disabled: false },
    ...servers.map((server) => {
      const metrics = (server.health?.metrics ?? {}) as ServerRuntimeMetrics;
      const cluster = metrics.swarmClusterId;
      const manager =
        swarmIdentityVerified(metrics) &&
        metrics.swarmRole === "manager" &&
        metrics.swarmControlAvailable === true &&
        Boolean(cluster);
      const ready = manager;
      const reason = t("projects.managerUnavailable");
      return {
        label: [server.name, ready ? "" : reason].filter(Boolean).join(" · "),
        value: server.id,
        disabled: !ready,
      };
    }),
  ];
}

export function deploymentServerOptions(
  servers: Server[],
  eligibility: DeploymentEligibility | undefined,
  selectedIds: string[],
  allowedIds?: string[],
  t?: (key: any, params?: any) => string,
) {
  const results = new Map(eligibility?.servers.map((item) => [item.serverId, item]));
  const options = servers.map((server) => {
    const result = results.get(server.id);
    const inScope = !allowedIds?.length || allowedIds.includes(server.id);
    const eligible = result?.eligible === true && inScope;
    const reason = !inScope
      ? t
        ? t("projects.notInAllowedDeployScope")
        : "不在允许部署范围"
      : result?.reasons.length
        ? deploymentBlockReason(
            result.reasons.map((item) => item.code),
            t,
          )
        : t
          ? t("projects.waitingDeployCheck")
          : "等待部署资格检查";
    const selected = selectedIds.includes(server.id);
    const eligibleLabel = t ? t("projects.deployable") : "可部署";
    const selectedReason = t
      ? t("projects.selectedNotDeployable", { reason })
      : `已选但不可部署（${reason}）`;
    return {
      value: server.id,
      label: `${server.name} · ${eligible ? eligibleLabel : selected ? selectedReason : reason}`,
      disabled: !eligible,
      reason: eligible ? "" : reason,
    };
  });
  const existing = new Set(options.map((item) => item.value));
  for (const id of selectedIds) {
    if (id && !existing.has(id)) {
      const invalidLabel = t ? t("projects.invalidServerScope") : "已失效（不属于项目可用服务器）";
      const notBelong = t ? t("projects.notBelongToProject") : "不属于项目可用服务器";
      options.push({
        value: id,
        label: `${id} · ${invalidLabel}`,
        disabled: true,
        reason: notBelong,
      });
      existing.add(id);
    }
  }
  return options;
}

/** 业务选择器显示能力与可处理原因，底层诊断留在预检和实例详情。 */
function deploymentBlockReason(codes: string[], t?: (key: any) => string) {
  if (codes.some((code) => code.includes("SSH_UNAVAILABLE")))
    return t ? t("deployments.connectionUnavailable") : "服务器连接不可用";
  if (codes.includes("SWARM_CLUSTER_MISMATCH"))
    return t ? t("deployments.clusterMismatch") : "不在同一部署集群";
  if (codes.some((code) => code.includes("NOT_AVAILABLE_TO_PROJECT")))
    return t ? t("projects.notBelongToProject") : "不属于项目可用服务器";
  return t ? t("deployments.pluginUnavailable") : "项目部署插件不可用";
}
