import type { PluginsRouteSearch } from "@/app/router";

const prefix = "iquops.pluginSelection.";
const selectionKeys = [
  "tab",
  "section",
  "serverId",
  "applicationId",
  "projectId",
  "instanceId",
  "tunnelId",
  "certificateId",
  "domainId",
  "deploymentId",
  "routeId",
  "serviceSlotKey",
] as const;

// 只保存对象定位，不恢复抽屉或待确认的操作。
export function rememberedPluginSelection(pluginId: string): PluginsRouteSearch {
  try {
    const stored = JSON.parse(window.localStorage.getItem(prefix + pluginId) ?? "{}");
    return {
      pluginId,
      ...Object.fromEntries(
        selectionKeys.flatMap((key) =>
          typeof stored?.[key] === "string" ? [[key, stored[key]]] : [],
        ),
      ),
    };
  } catch {
    return { pluginId };
  }
}

export function savePluginSelection(pluginId: string, search: PluginsRouteSearch) {
  try {
    window.localStorage.setItem(
      prefix + pluginId,
      JSON.stringify(Object.fromEntries(selectionKeys.map((key) => [key, search[key]]))),
    );
  } catch {
    // 偏好存储不可用时仍可正常导航。
  }
}

export function hasPluginSelection(search: PluginsRouteSearch) {
  return selectionKeys.some((key) => Boolean(search[key]));
}
