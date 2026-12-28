import {
  type GatewayRouteInput,
  gatewayRouteSchema,
  gatewayRoutesSchema,
} from "@/contracts/gateway";
import type { OperationRun } from "@/contracts/types";
import { fetchJson } from "@/shared/api/client";

const collection = (serverId: string) => `servers/${encodeURIComponent(serverId)}/gateway/routes`;

export async function fetchGatewayRoutes(serverId: string) {
  return gatewayRoutesSchema.parse(await fetchJson(collection(serverId)));
}

export async function createGatewayRoute(serverId: string, input: GatewayRouteInput) {
  return gatewayRouteSchema.parse(
    await fetchJson(collection(serverId), { method: "POST", body: input }),
  );
}

export async function updateGatewayRoute(
  serverId: string,
  routeId: string,
  input: GatewayRouteInput,
) {
  return gatewayRouteSchema.parse(
    await fetchJson(`${collection(serverId)}/${encodeURIComponent(routeId)}`, {
      method: "PUT",
      body: input,
    }),
  );
}

export async function deleteGatewayRoute(serverId: string, routeId: string, requestKey: string) {
  return fetchJson<OperationRun>(`${collection(serverId)}/${encodeURIComponent(routeId)}`, {
    method: "DELETE",
    requestKey,
  });
}

export async function publishGatewayRoute(
  serverId: string,
  routeId: string,
  requestKey: string,
): Promise<OperationRun> {
  return fetchJson(`${collection(serverId)}/${encodeURIComponent(routeId)}/publish`, {
    method: "POST",
    body: {},
    requestKey,
  });
}
