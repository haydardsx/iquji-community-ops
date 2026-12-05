import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";
import { openPluginInstanceMenu } from "./plugin-maintenance-guide";

/** 引导只定位精确服务器上的预检入口，不读取远端证书或提交接管。 */
export async function certificateHandoverGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  free();
  const instances = await fetchJson<{ items: PluginInstance[] }>(
    `servers/${encodeURIComponent(a.target)}/plugins`,
  );
  const matches = instances.items.filter(
    (instance) =>
      instance.serverId === a.target &&
      instance.pluginId === "iquops-cert" &&
      instance.status === "running",
  );
  if (matches.length !== 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const instance = matches[0];
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-cert",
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
    const button =
      menu && tagged("data-ops-guide-open", `certificate.handover.preview/${a.target}`, menu);
    return button?.getAttribute("data-ops-guide-instance") === instance.id &&
      button.getAttribute("data-ops-guide-server") === a.target
      ? button
      : null;
  };
  await awaitUI(() => Boolean(control()));
  return result(control(), "open");
}
