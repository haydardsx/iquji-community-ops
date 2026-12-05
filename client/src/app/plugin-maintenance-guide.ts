import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Args, free, type Located, result, tagged } from "./action-guide-context";
import { awaitUI } from "./automation-navigation";

const maintenance = new Set(["plugin_upgrade", "plugin_stop", "plugin_uninstall"]);

/** 仅打开已核实实例的菜单；预检和维护仍需用户选择具体动作。 */
export async function openPluginInstanceMenu(
  instance: Pick<PluginInstance, "id" | "serverId" | "pluginId">,
) {
  const ensureCurrent = () => {
    const current = liveControls.scopes.get("plugin-instances")?.();
    if (
      current?.target !== instance.serverId ||
      current.facts?.instanceId !== instance.id ||
      current.facts?.pluginId !== instance.pluginId
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    const scope = tagged("data-ops-guide-object", instance.id);
    if (!scope) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    const menu = tagged("data-ops-guide-instance-actions", instance.id);
    free(
      [scope.closest('[role="dialog"]'), menu?.closest('[role="dialog"]')].filter(
        (item): item is Element => Boolean(item),
      ),
    );
  };
  await awaitUI(() => liveControls.openers.has(`plugin.maintenance/${instance.id}`));
  ensureCurrent();
  liveControls.openers.get(`plugin.maintenance/${instance.id}`)?.();
  await awaitUI(() => Boolean(tagged("data-ops-guide-instance-actions", instance.id)));
  ensureCurrent();
  return tagged("data-ops-guide-instance-actions", instance.id);
}

/** 更多菜单通过 portal 挂载，但动作必须继续绑定原实例。这里只定位，不点击。 */
export function locatePluginMaintenance(a: Args, scope: HTMLElement): Located | undefined {
  if (!maintenance.has(a.action)) return;
  const menu = tagged("data-ops-guide-instance-actions", a.instance);
  const control =
    menu && tagged("data-ops-guide-action", a.action.replace("plugin_", "plugin."), menu);
  if (control) return result(control, "pluginOperation");
  return result(tagged("data-ops-guide-menu", "plugin.maintenance", scope), "openMenu");
}

/** 用户已打开同一实例的更多菜单时保留它，重新核验授权目标后继续引导。 */
export async function existingPluginMaintenanceGuide(a: Args): Promise<Located | undefined> {
  if (!maintenance.has(a.action) || !a.instance || !a.target) return;
  const scope = tagged("data-ops-guide-object", a.instance);
  const current = liveControls.scopes.get("plugin-instances")?.();
  if (!scope || !current) return;
  if (current.target !== a.target || current.facts?.instanceId !== a.instance)
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const ensureCurrent = () => {
    const live = liveControls.scopes.get("plugin-instances")?.();
    if (
      live?.target !== a.target ||
      live.facts?.instanceId !== a.instance ||
      live.facts?.pluginId !== current.facts?.pluginId
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  };
  const instances = await fetchJson<{
    items: { id: string; serverId: string; pluginId: string }[];
  }>("platform/plugin-instances");
  const instance = instances.items.find((item) => item.id === a.instance);
  if (
    !instance ||
    instance.serverId !== a.target ||
    instance.pluginId !== current.facts.pluginId ||
    (a.plugin && instance.pluginId !== a.plugin)
  )
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  ensureCurrent();
  const menu = tagged("data-ops-guide-instance-actions", a.instance);
  const allowed = [scope.closest('[role="dialog"]'), menu?.closest('[role="dialog"]')].filter(
    (item): item is Element => Boolean(item),
  );
  free(allowed);
  if (a.package) {
    const packages = await fetchJson<{ items: { id: string; manifest: { id: string } }[] }>(
      "platform/plugins",
    );
    if (
      !packages.items.some(
        (item) => item.id === a.package && item.manifest.id === instance.pluginId,
      )
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    ensureCurrent();
    free(allowed);
    current.controls?.package.run(a.package);
    await awaitUI(
      () => liveControls.scopes.get("plugin-instances")?.().facts?.packageId === a.package,
    );
  }
  ensureCurrent();
  free(allowed);
  return locatePluginMaintenance(a, scope);
}
