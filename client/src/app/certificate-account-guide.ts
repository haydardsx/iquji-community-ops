import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function certificateAccountGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  const listing = a.action === "certificate_accounts";
  const creating = a.action === "certificate_account_save" && a.target === "certificates";
  if (
    (listing && a.target !== "certificates") ||
    (a.action === "certificate_account_delete" && a.target === "certificates")
  )
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  free();
  if (!listing && !creating) {
    const accounts = await fetchJson<{ items: { id: string }[] }>("platform/certificate-accounts");
    if (!accounts.items.some((item) => item.id === a.target))
      throw Error("AUTOMATION_OBJECT_DELETED");
  }
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-cert",
      tab: "accounts",
      ...(!listing && !creating ? { target: a.target } : {}),
    },
    pages,
    free,
  );
  await awaitUI(() => liveControls.scopes.get("certificate-accounts")?.().facts?.ready === true);
  free();
  if (listing) return result(tagged("data-ops-guide-action", "certificate.accounts"), "page");
  if (creating) return result(tagged("data-ops-guide-open", "certificate.account.create"), "open");
  await awaitUI(() => {
    const scope = liveControls.scopes.get("certificate-account")?.();
    return scope?.target === a.target && scope.facts?.ready === true;
  });
  free();
  const panel = tagged("data-ops-guide-account-panel", a.target);
  const action =
    a.action === "certificate_account_delete"
      ? "certificate.account.delete"
      : "certificate.account.edit";
  return result(panel && tagged("data-ops-guide-action", action, panel), "pluginOperation");
}
