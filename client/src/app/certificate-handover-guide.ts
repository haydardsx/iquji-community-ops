import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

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
      tab: "certificates",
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
    const button = tagged("data-ops-guide-open", `certificate.handover.preview/${a.target}`);
    return button?.getAttribute("data-ops-guide-action") === "certificate.handover.preview" &&
      button.getAttribute("data-ops-guide-instance") === instance.id &&
      button.getAttribute("data-ops-guide-server") === instance.serverId
      ? button
      : null;
  };
  await awaitUI(() => Boolean(control()));
  current();
  return result(control(), "open");
}
