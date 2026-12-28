import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function sharedEnvironmentGuide({ a, pages }: Context) {
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  free();
  await navigateAutomationPage({ page: "servers", tab: "runtime", target: a.target }, pages, free);
  const control = () => {
    const element = tagged("data-ops-guide-action", "server.shared-environment");
    return element?.getAttribute("data-ops-guide-server") === a.target ? element : null;
  };
  await awaitUI(() => Boolean(control()));
  free(control()?.closest('[role="dialog"]'));
  return result(control(), "open");
}
