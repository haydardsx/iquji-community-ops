import { bundledWorkspaces } from "@/features/plugins/workspace-registry";
import { liveControls } from "@/shared/desktop/automation-controls";
import { type Args, type Context, free, result, tagged, visible } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";
export async function deploymentGuide({ a, pages }: Context) {
  if (!deploymentControl(a.target, "server_deployments")) {
    free();
    const workspace = bundledWorkspaces.find((entry) => entry.kind === "deployments");
    if (!workspace) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    await navigateAutomationPage(
      {
        page: "plugins",
        plugin: workspace.id,
        tab: "deployments",
      },
      pages,
      free,
    );
    await awaitUI(() => liveControls.openers.has(`server.deployments/${a.target}`));
    const open = liveControls.openers.get(`server.deployments/${a.target}`);
    if (!open) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    open();
  }
  return locateDeploymentGuide(a);
}

function deploymentControl(server: string, action: string) {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-ops-guide-server]")).find(
    (el) =>
      el.getAttribute("data-ops-guide-server") === server &&
      el.getAttribute("data-ops-guide-action") === action &&
      visible(el),
  );
}

export async function locateDeploymentGuide(a: Args) {
  const list = () => deploymentControl(a.target, "server_deployments");
  await awaitUI(() => Boolean(list()));
  free(list()?.closest('[role="dialog"]'));
  if (a.action === "server_deployments_refresh")
    return result(deploymentControl(a.target, a.action), a.action);
  if (a.action === "server_deployments") return result(list(), a.action);
  if (!a.application) return result(list(), "chooseDeployment");
  await awaitUI(() => list()?.getAttribute("aria-busy") !== "true");
  free(list()?.closest('[role="dialog"]'));
  const panel = list();
  return result(panel && tagged("data-ops-guide-application", a.application, panel), a.action);
}
