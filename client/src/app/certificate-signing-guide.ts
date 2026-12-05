import type { PageCatalog } from "@/contracts/pages";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Args, free, type Located, result, visible } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function certificatePluginGuide(a: Args, pages: PageCatalog): Promise<Located> {
  if (!["request", "release"].includes(a.pluginAction)) throw Error("AUTOMATION_ARGUMENT_INVALID");
  let argumentsValue: unknown;
  try {
    argumentsValue = JSON.parse(a.arguments || "{}");
  } catch {
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  }
  if (
    !argumentsValue ||
    typeof argumentsValue !== "object" ||
    Array.isArray(argumentsValue) ||
    Object.keys(argumentsValue).some((key) => key !== "certificateId")
  )
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  const certificate = (argumentsValue as { certificateId?: unknown }).certificateId;
  if (typeof certificate !== "string" || !certificate) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-cert",
      tab: "certificates",
      target: a.target,
      instance: a.instance,
      certificate,
    },
    pages,
    free,
  );
  await awaitUI(() => liveControls.scopes.get("certificate-workspace")?.().facts?.ready === true);
  const facts = liveControls.scopes.get("certificate-workspace")?.().facts;
  if (!facts?.available || facts.instanceId !== a.instance || facts.certificateId !== certificate)
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const control = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-ops-guide-action]")).find(
      (node) =>
        node.getAttribute("data-ops-guide-action") === `plugin.iquops-cert.${a.pluginAction}` &&
        node.getAttribute("data-ops-guide-instance") === a.instance &&
        node.getAttribute("data-ops-guide-certificate") === certificate &&
        visible(node),
    );
  await awaitUI(() => Boolean(control()));
  free(control()?.closest('[role="dialog"]'));
  return result(control(), "pluginOperation");
}
