import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function releaseCheckGuide({ a, pages }: Context) {
  if (a.target !== "workspace") throw Error("AUTOMATION_ARGUMENT_INVALID");
  free();
  await navigateAutomationPage({ page: "settings", tab: "general" }, pages, free);
  const control = () => tagged("data-ops-guide-action", "release.check");
  await awaitUI(() => Boolean(control()));
  free();
  return result(control(), "open");
}
