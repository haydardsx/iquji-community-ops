import type { PluginsRouteSearch } from "@/app/router";
import type { GatewayHealth } from "@/contracts/gateway";

export type GatewayRoute = GatewayHealth["status"]["routes"][string];
export type GatewayConsumer = NonNullable<GatewayRoute["consumer"]>;

/** 仅信任服务端核对后的归属；未知来源不从 owner 字符串猜测插件。 */
export function gatewayConsumerRoutes(gateway?: GatewayHealth) {
  return Object.values(gateway?.status.routes ?? {}).filter(
    (route) => route.consumer?.pluginId !== "iquops-tinyslb",
  );
}

export function gatewayConsumerLocation(
  consumer?: GatewayConsumer,
): PluginsRouteSearch | undefined {
  if (!consumer?.resourceId) return;
  if (consumer.pluginId === "iquops-deploy" && consumer.kind === "jenkins-access")
    return {
      pluginId: "iquops-deploy",
      drawer: "install",
      serverId: consumer.resourceId,
      section: "jenkins-access",
    };
  if (
    consumer.pluginId === "iquops-frps" &&
    ["tunnel-control", "tunnel-mapping"].includes(consumer.kind)
  )
    return { pluginId: "iquops-frps", tab: "tunnels", tunnelId: consumer.resourceId };
}

export function gatewayConsumerRouteState(route: GatewayRoute) {
  const targets = route.targets.filter((target) => target.state === "active" && target.weight > 0);
  if (!targets.length)
    return { key: "gatewayConsumers.noBackends" as const, tone: "neutral" as const };
  const healthy = targets.filter((target) => target.observation?.healthy).length;
  if (healthy === targets.length)
    return { key: "gatewayConsumers.ready" as const, tone: "success" as const };
  if (healthy > 0) return { key: "gatewayConsumers.partial" as const, tone: "warning" as const };
  if (targets.some((target) => !target.observation))
    return { key: "gatewayConsumers.pending" as const, tone: "neutral" as const };
  return { key: "gatewayConsumers.unavailable" as const, tone: "danger" as const };
}
