import { type Context, free, result, tagged } from "./action-guide-context";
import {
  awaitUI,
  navigateAutomationPage,
  readDeploymentIdentity,
  revealDeploymentPanel,
} from "./automation-navigation";

export async function workspaceGuide({ a, pages }: Context) {
  free();
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  if (a.action.startsWith("domain_")) {
    await navigateAutomationPage({ page: "domains", target: a.target }, pages, free);
    const anchor = () =>
      a.action === "domain_servers_set"
        ? tagged("data-ops-guide-domain-edit", a.target)
        : a.action === "domain_dns_check"
          ? tagged("data-ops-guide-domain-check", a.target)
          : undefined;
    await awaitUI(() => Boolean(anchor()));
    free(anchor()?.closest('[role="dialog"]'));
    return result(anchor(), "page");
  }
  if (a.action.startsWith("deployment_")) {
    const deployment = await readDeploymentIdentity(a.target);
    const setup = a.action === "deployment_setup";
    await navigateAutomationPage(
      {
        page: "plugins",
        plugin: "iquops-deploy",
        tab: "deployments",
        target: deployment.projectId,
        application: deployment.applicationId,
        deployment: a.target,
        section: setup ? "source" : "config",
      },
      pages,
      free,
    );
    if (a.action === "deployment_runtime_set")
      return result(await revealDeploymentPanel(a.target, "runtime"), "page");
    const card = () => {
      const element = setup
        ? tagged("data-ops-guide-form", "deployment.setup")
        : tagged("data-deployment-panel", "deployment.services");
      return element?.getAttribute("data-ops-guide-deployment") === a.target ? element : null;
    };
    await awaitUI(() => Boolean(card()));
    return result(card(), "page");
  }
  await navigateAutomationPage(
    { page: "plugins", plugin: "iquops-tinyslb", tab: "access", target: a.target },
    pages,
    free,
  );
  const panel = () => {
    return tagged("data-ops-guide-gateway", a.target);
  };
  await awaitUI(() => Boolean(panel()));
  return result(panel(), "page");
}
