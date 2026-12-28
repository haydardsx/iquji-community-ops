import type { FrpTunnel, Server } from "@/contracts/types";

/** 服务器是工作区主选择，只有未指定服务器时才从隧道深链还原目标。 */
export function resolveTunnelWorkspaceSelection(
  serverId: string | undefined,
  tunnelId: string | undefined,
  servers: Server[],
  tunnels: FrpTunnel[],
) {
  const routedTunnel = tunnels.find((tunnel) => tunnel.id === tunnelId);
  const selectedServerId = serverId || routedTunnel?.serverId || servers[0]?.id;
  // 仅没有指定隧道时默认显示当前服务器的首条记录，不替换失效或跨服务器的深链。
  const tunnel = tunnelId
    ? routedTunnel
    : tunnels.find((item) => item.serverId === selectedServerId);
  return {
    serverId: selectedServerId,
    tunnel: tunnel && tunnel.serverId === selectedServerId ? tunnel : null,
  };
}

export function tunnelsForServer(tunnels: FrpTunnel[], serverId?: string) {
  return serverId ? tunnels.filter((tunnel) => tunnel.serverId === serverId) : [];
}
