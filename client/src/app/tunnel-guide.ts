import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

// 仅引导定位服务器和创建表单；不会执行预检、提交或隐式安装。
export async function tunnelCreateGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  free();
  const servers = await fetchJson<{ items: { id: string }[] }>("servers");
  if (!servers.items.some((server) => server.id === a.target))
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  await navigateAutomationPage(
    { page: "plugins", plugin: "iquops-frps", tab: "tunnels" },
    pages,
    free,
  );
  await awaitUI(() => liveControls.scopes.get("tunnels")?.().facts?.ready === true);
  free();
  const create = liveControls.openers.get("tunnel.create");
  if (!create) throw Error("AUTOMATION_FORM_UNAVAILABLE");
  create();
  await awaitUI(() => Boolean(liveControls.forms.get("tunnel.create")));
  const form = liveControls.forms.get("tunnel.create");
  form?.().fields.serverId(a.target);
  await awaitUI(() => form?.().values.serverId === a.target);
  return result(
    tagged(
      "data-ops-guide-field",
      "serverId",
      tagged("data-ops-guide-form", "tunnel.create") ?? document,
    ),
    "fill",
  );
}
