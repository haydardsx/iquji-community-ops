import type { GatewayRouteConfig, GatewayRouteInput } from "@/contracts/gateway";
import type { GatewayPrefill } from "./TinySLBWorkspace";

type Target = GatewayRouteInput["upstreams"][number];

export function entryChoice(routes: GatewayRouteConfig[], prefill: GatewayPrefill) {
  const entries = routes.filter((route) => route.applicationId === prefill.applicationId);
  return {
    entries,
    route: entries.length === 1 && entries[0].status !== "pending" ? entries[0] : undefined,
  };
}

/** 再次填入只更新本次草稿的目标。保留相同服务的名称和分流权重。 */
export function forwardingTargets(
  route?: GatewayRouteConfig,
  prefill?: GatewayPrefill,
): Target[] | undefined {
  if (!prefill) return route?.upstreams;
  const previous = route?.upstreams ?? [];
  return prefill.upstreams.map(({ id, name, protocol, address, port, weight }) => {
    const known =
      previous.find((item) => item.id === id) ??
      previous.find(
        (item) => item.address === address && item.port === port && item.protocol === protocol,
      );
    return {
      id: id || crypto.randomUUID(),
      name: known?.name ?? name,
      protocol,
      address,
      port,
      weight: known?.weight ?? weight ?? 1,
    };
  });
}

export function validPaths(paths: string[]) {
  return (
    paths.length > 0 &&
    paths.length <= 100 &&
    new Set(paths).size === paths.length &&
    paths.every(
      (path) =>
        path.startsWith("/") &&
        !path.startsWith("/.well-known/acme-challenge/") &&
        !/[\r\n?#]|%(?![a-fA-F0-9]{2})/.test(path) &&
        !path.includes(String.fromCharCode(0)) &&
        new TextEncoder().encode(path).length <= 1024,
    )
  );
}

export function trafficShare(target: Target, targets: Target[]) {
  const total = targets.reduce((sum, item) => sum + item.weight, 0);
  if (targets.length < 2 || total <= 0 || target.weight <= 0) return "";
  const share = (target.weight * 100) / total;
  return `${share < 0.1 ? "<0.1" : String(Math.round(share * 10) / 10)}%`;
}
