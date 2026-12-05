import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";
import { openPluginInstanceMenu } from "./plugin-maintenance-guide";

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
      tab: "instances",
      drawer: "install",
      target: a.target,
      instance: instance.id,
    },
    pages,
    free,
  );
  const menu = await openPluginInstanceMenu(instance);
  const control = () => {
    const element = menu && tagged("data-ops-guide-action", "monitoring.rebind", menu);
    return element?.getAttribute("data-ops-guide-server") === a.target &&
      element.getAttribute("data-ops-guide-instance") === instance.id
      ? element
      : null;
  };
  await awaitUI(() => Boolean(control()));
  return result(control(), "open");
}
