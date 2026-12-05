import type { GatewayHealth } from "@/contracts/gateway";

/** 与网关探测身份一致，不把同一 task 的不同端口或就绪策略合并。 */
export function gatewayTargetSummary(gateway?: GatewayHealth) {
  const targets = new Map<string, boolean>();
  for (const route of Object.values(gateway?.status.routes ?? {})) {
    for (const target of route.targets) {
      const identity = JSON.stringify([
        route.applicationId,
        target.id,
        target.generation,
        target.address,
        target.port,
        target.health.protocol ?? "",
        target.health.path,
        target.health.statusCodes,
      ]);
      targets.set(identity, target.observation?.healthy === true);
    }
  }
  return { total: targets.size, healthy: [...targets.values()].filter(Boolean).length };
}
