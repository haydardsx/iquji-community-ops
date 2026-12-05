import type { PageCatalog } from "@/contracts/pages";
import { liveControls } from "@/shared/desktop/automation-controls";
import { workspaceHasDrafts } from "@/shared/desktop/workspace-interactions";
import { tutorialActive } from "@/shared/tutorial/controller";
import { visibleDialog } from "./automation-navigation";

export type Args = Record<string, string>;
export type Editing = { client: string; read: unknown; target: string };
export type Located = { anchor: HTMLElement; hint: string };
export type Context = { a: Args; pages: PageCatalog; owner: string; editing?: Editing };
export const free = (except?: Element | null | readonly Element[]) => {
  if (tutorialActive()) throw Error("AUTOMATION_TUTORIAL_ACTIVE");
  if (workspaceHasDrafts() || liveControls.forms.size || visibleDialog(except))
    throw Error("AUTOMATION_DRAFT_ACTIVE");
};
export function visible(el: HTMLElement) {
  return (
    !!el.getClientRects().length &&
    getComputedStyle(el).visibility !== "hidden" &&
    !el.closest('[hidden],[inert],[aria-hidden="true"]')
  );
}
export function tagged(attribute: string, key: string, root: ParentNode = document) {
  return Array.from(root.querySelectorAll<HTMLElement>(`[${attribute}]`)).find(
    (el) => el.getAttribute(attribute) === key && visible(el),
  );
}
export function result(anchor: HTMLElement | undefined | null, hint: string): Located {
  if (!anchor || !visible(anchor)) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  if (anchor.closest(':disabled,[aria-disabled="true"]'))
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return { anchor, hint };
}
export function selectedTab(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(visible);
}
