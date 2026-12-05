import { liveControls } from "@/shared/desktop/automation-controls";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function secretTagGuide({ a, pages }: Context) {
  free();
  await navigateAutomationPage({ page: "secrets" }, pages, free);
  free();
  const open = liveControls.openers.get("secret.tags");
  if (!open) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  open();
  await awaitUI(() => liveControls.scopes.get("secret-tags")?.().facts?.ready === true);
  const panel = tagged("data-ops-guide-action", "secret.tags");
  free(panel?.closest('[role="dialog"]'));
  if (a.action === "secret_tags") {
    if (a.target !== "secrets") throw Error("AUTOMATION_ARGUMENT_INVALID");
    return result(panel, "page");
  }
  if (a.action === "secret_tag_save" && a.target === "secrets")
    return result(tagged("data-ops-guide-field", "secret.tagName", panel), "fill");
  const row = panel && tagged("data-ops-guide-object", a.target, panel);
  if (!row) throw Error("AUTOMATION_OBJECT_DELETED");
  return result(
    tagged(
      "data-ops-guide-action",
      a.action === "secret_tag_delete" ? "secret.tag.delete" : "secret.tag.edit",
      row,
    ),
    "submit",
  );
}
