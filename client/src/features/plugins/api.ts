import { gatewayHealthSchema } from "@/contracts/gateway";
import {
  type PluginOperation,
  pluginFrontendSchema,
  pluginHomeCardsSchema,
  pluginInstancesSchema,
  pluginOperationRunSchema,
  pluginOperationSchema,
  pluginPackagesSchema,
} from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";

export const pluginQueryKey = ["plugins"];
export async function fetchPluginCatalog() {
  return pluginPackagesSchema.parse(await fetchJson("platform/plugins"));
}
export async function fetchPluginPackages() {
  const catalog = await fetchPluginCatalog();
  const items = catalog.items.filter((pkg) => !pkg.choice);
  return { items, total: items.length };
}
export async function changePluginPackage(
  id: string,
  choice: "enable" | "disable",
  requestKey: string,
) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`platform/plugins/${encodeURIComponent(id)}/${choice}`, {
      method: "POST",
      requestKey,
    }),
  );
}
export async function fetchPluginHomeCards() {
  return pluginHomeCardsSchema.parse(await fetchJson("platform/home/cards"));
}
export async function fetchPluginInstances(serverId?: string) {
  return pluginInstancesSchema.parse(
    await fetchJson(
      serverId ? `servers/${encodeURIComponent(serverId)}/plugins` : "platform/plugin-instances",
    ),
  );
}
export async function fetchPluginFrontend(instanceId: string) {
  return pluginFrontendSchema.parse(
    await fetchJson(`platform/plugin-instances/${encodeURIComponent(instanceId)}/frontend`),
  );
}
export async function requestPluginOperation(
  serverId: string,
  operation: PluginOperation,
  requestKey: string,
) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`servers/${encodeURIComponent(serverId)}/plugins/operations`, {
      method: "POST",
      body: pluginOperationSchema.parse(operation),
      requestKey,
    }),
  );
}
export async function importPluginPackage(file: File, requestKey: string) {
  return pluginOperationRunSchema.parse(
    await fetchJson("platform/plugins/import", {
      method: "POST",
      binary: file,
      requestKey,
    }),
  );
}
export async function removePluginPackage(id: string, requestKey: string) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`platform/plugins/${encodeURIComponent(id)}`, {
      method: "DELETE",
      requestKey,
    }),
  );
}

export async function fetchGatewayHealth(serverId: string) {
  return gatewayHealthSchema.parse(
    await fetchJson(`servers/${encodeURIComponent(serverId)}/gateway/health`),
  );
}
