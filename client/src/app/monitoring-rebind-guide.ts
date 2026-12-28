import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

/** 引导只定位既有按钮，不自动预检、填写身份或创建确认任务。 */
export async function monitoringRebindGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  free();
  const instances = await fetchJson<{ items: PluginInstance[] }>(
    `servers/${encodeURIComponent(a.target)}/plugins`,
  );
  const matches = instances.items.filter(
    (instance) => instance.serverId === a.target && instance.pluginId === "iquops-health",
  );
  if (matches.length !== 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const instance = matches[0];
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-health",
      tab: "monitoring",
      target: a.target,
      instance: instance.id,
    },
    pages,
    free,
  );
  const current = () => {
    const scope = liveControls.scopes.get("plugin-sidebar-maintenance")?.();
    if (
      scope?.target !== instance.serverId ||
      scope.facts?.instanceId !== instance.id ||
      scope.facts?.pluginId !== instance.pluginId
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  };
  const control = () => {
    const element = tagged("data-ops-guide-action", "monitoring.rebind");
    return element?.getAttribute("data-ops-guide-server") === instance.serverId &&
      element.getAttribute("data-ops-guide-instance") === instance.id
      ? element
      : null;
  };
  await awaitUI(() => Boolean(control()));
  current();
  return result(control(), "open");
}
