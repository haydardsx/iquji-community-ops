import type { PageID, PageCatalog as Pages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import { jenkinsAccessDestination } from "./jenkins-access-navigation";
import { router } from "./router";
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function awaitUI(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await pause(40);
  }
  throw Error("AUTOMATION_TARGET_UNAVAILABLE");
}
export function visibleDialog(except?: Element | null | readonly Element[]) {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).some(
    (el) =>
      !(Array.isArray(except) ? except.includes(el) : el === except) &&
      !Array.from(el.querySelectorAll("[data-ops-action-card]")).some(
        (card) => card.closest('[role="dialog"]') === el,
      ) &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === "visible" &&
      !el.closest('[aria-hidden="true"],[inert]'),
  );
}

// 只有已定位同一服务器的部署实例父抽屉可被表单打开操作复用。
export function jenkinsAutomationParent(target: string) {
  const [form, serverId, extra] = target.split("/");
  if (!["server.jenkins.bind", "server.jenkins.unbind"].includes(form)) return undefined;
  if (!serverId || extra) throw Error("AUTOMATION_ARGUMENT_INVALID");
  const scope = liveControls.scopes.get("plugins")?.();
  if (
    scope?.facts?.pluginId !== "iquops-deploy" ||
    scope.target !== serverId ||
    scope.facts.drawer !== "install"
  )
    throw Error("AUTOMATION_OBJECT_REQUIRED");
  const panel = Array.from(
    document.querySelectorAll<HTMLElement>('[data-ops-guide-action="plugin.install-list"]'),
  ).find(
    (element) =>
      element.getClientRects().length > 0 &&
      !element.closest('[hidden],[inert],[aria-hidden="true"]'),
  );
  const selected =
    panel &&
    Array.from(panel.querySelectorAll<HTMLElement>("[data-ops-guide-object]")).some(
      (element) => element.getAttribute("data-ops-guide-object") === serverId,
    );
  if (!selected) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return panel?.closest('[role="dialog"]');
}

// 网关表单要求先显式导航到目标应用，不采用工作区默认选中的应用。
export function ensureAutomationFormTarget(target: string): string | undefined {
  const [id, requestedApplication] = target.split("/");
  if (["application.source", "deployment.edit", "deployment.create"].includes(id)) {
    const workspace = liveControls.scopes.get("plugins")?.();
    const scope = liveControls.scopes.get(
      id === "deployment.create" ? "deployment-workspace" : "application-detail",
    )?.();
    const object = id === "deployment.create" ? scope?.facts?.applicationId : scope?.target;
    if (
      typeof object !== "string" ||
      !object ||
      workspace?.facts?.pluginId !== "iquops-deploy" ||
      workspace.tab !== "deployments" ||
      (id !== "deployment.create" && workspace.target !== object) ||
      (id === "application.source" && scope?.tab !== "source") ||
      (requestedApplication && requestedApplication !== object)
    )
      throw Error("AUTOMATION_OBJECT_REQUIRED");
    return object;
  }
  if (!["application.gateway", "application.published-ports"].includes(id)) return;
  const workspace = liveControls.scopes.get("plugins")?.();
  const application = liveControls.scopes.get("tinyslb-applications")?.();
  if (
    !application?.target ||
    application.tab !== "access" ||
    workspace?.target !== application.target ||
    workspace.tab !== "access" ||
    workspace.facts?.pluginId !== "iquops-tinyslb" ||
    workspace.facts.section !== "applications" ||
    (requestedApplication && requestedApplication !== application.target)
  )
    throw Error("AUTOMATION_OBJECT_REQUIRED");
  return application.target;
}

type Args = Record<string, string>;
type DeploymentIdentity = { id: string; applicationId: string; projectId: string };

// 发布动作的授权目标是部署，应用资产身份只用于定位其所属项目。
export async function readDeploymentIdentity(id: string) {
  const item = await fetchJson<DeploymentIdentity>(`deployments/${encodeURIComponent(id)}`);
  if (item.id !== id || !item.applicationId || !item.projectId)
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return item;
}
async function requireListed(route: string, id: string) {
  const list = await fetchJson<{ items: { id: string }[] }>(route);
  if (!list.items.some((row) => row.id === id)) throw Error("AUTOMATION_OBJECT_DELETED");
}

export async function navigateAutomationPage(a: Args, pages: Pages, ensureAvailable: () => void) {
  // 旧穿透命令仍使用原隧道身份授权，导航统一进入插件工作区。
  if (a.page === "tunnels") {
    await navigatePluginPage(
      { ...a, page: "plugins", plugin: "iquops-frps", tab: "tunnels" },
      pages,
      ensureAvailable,
    );
    if (a.tab) {
      const read = liveControls.scopes.get("tunnels-detail");
      if (!read) throw Error("AUTOMATION_OBJECT_REQUIRED");
      read().select?.(a.tab);
      await awaitUI(() => read().tab === a.tab);
    }
    return;
  }
  if (a.page === "plugins") return navigatePluginPage(a, pages, ensureAvailable);
  if (!Object.hasOwn(pages, a.page) || (a.tab && !pages[a.page as PageID]?.tabs.includes(a.tab)))
    throw Error("AUTOMATION_PAGE_INVALID");
  if (a.deployment || a.drawer || a.instance || a.plugin || a.section || a.certificate || a.domain)
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  const page = a.page as PageID;
  const resource = (
    {
      servers: { route: "servers", key: "serverId" },
      projects: { route: "projects", key: "projectId" },
      domains: { route: "secrets/domains" },
      secrets: { route: "secrets/assets" },
    } as Record<string, { route: string; key?: string }>
  )[page];
  if ((a.target && !resource) || (a.application && page !== "projects"))
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  if (a.target) await requireListed(resource.route, a.target);
  if (a.application) {
    if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
    await requireListed(`projects/${encodeURIComponent(a.target)}/applications`, a.application);
  }
  ensureAvailable();
  const search: Record<string, string> = {};
  if (a.target && resource.key) search[resource.key] = a.target;
  if (a.application) search.applicationId = a.application;
  if (page === "projects" && !a.application) search.projectView = "overview";
  if (a.tab && page === "projects") search.projectTab = a.tab;
  if (a.tab && page === "home") search.tab = a.tab;
  await router.navigate({
    to: pages[page].path,
    search,
    hash: page === "settings" ? a.tab : undefined,
  });
  if (page === "settings" && a.tab) window.dispatchEvent(new HashChangeEvent("hashchange"));
  await awaitUI(
    () =>
      liveControls.scopes.has(page) &&
      (!a.target || !resource.key || liveControls.scopes.get(page)?.().target === a.target),
  );
  if (a.target && !resource.key) {
    await awaitUI(() => liveControls.scopes.get(page)?.().facts?.ready === true);
    ensureAvailable();
    const details = liveControls.scopes.get(page)?.().controls?.details;
    if (!details) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    details.run(a.target);
    await awaitUI(() => liveControls.scopes.get(page)?.().target === a.target);
  }
  if (a.tab && page === "servers") {
    const read = liveControls.scopes.get("servers-detail");
    if (!read) throw Error("AUTOMATION_OBJECT_REQUIRED");
    read().select?.(a.tab);
    await awaitUI(() => read().tab === a.tab);
  }
  if (a.application)
    await awaitUI(() => liveControls.scopes.get("application-asset")?.().target === a.application);
  if (a.tab && (page === "settings" || page === "home"))
    await awaitUI(() => liveControls.scopes.get(page)?.().tab === a.tab);
}

async function navigatePluginPage(a: Args, pages: Pages, ensureAvailable: () => void) {
  const packages = await fetchJson<{ items: { manifest: { id: string } }[] }>("platform/plugins");
  const instances = await fetchJson<{
    items: { id: string; pluginId: string; serverId: string }[];
  }>("platform/plugin-instances");
  let instance = a.instance ? instances.items.find((item) => item.id === a.instance) : undefined;
  if (a.instance && !instance) throw Error("AUTOMATION_OBJECT_DELETED");
  if (instance && a.target !== instance.serverId) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  let pluginId = a.plugin || instance?.pluginId || "iquops-tinyslb";
  if (
    !packages.items.some((item) => item.manifest.id === pluginId) ||
    (instance && instance.pluginId !== pluginId)
  )
    throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const jenkins = jenkinsAccessDestination(
    { pluginId, tab: a.tab, section: a.section, serverId: a.target, instanceId: a.instance },
    instances.items,
  );
  if (jenkins) {
    if (
      a.application ||
      a.deployment ||
      a.domain ||
      a.certificate ||
      (a.drawer && a.drawer !== "install")
    )
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    pluginId = jenkins.pluginId;
    if (!packages.items.some((item) => item.manifest.id === pluginId))
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    a = {
      ...a,
      plugin: pluginId,
      tab: jenkins.tab,
      section: jenkins.section,
      target: jenkins.serverId ?? "",
      instance: jenkins.instanceId ?? "",
    };
    instance = instances.items.find((item) => item.id === a.instance);
  }
  const legacySection =
    pluginId === "iquops-tinyslb" && ["redirects", "gateway"].includes(a.tab) ? a.tab : "";
  const section = a.section || legacySection;
  const allowedTabs: Record<string, string[]> = {
    "iquops-tinyslb": ["access", "cluster", "instances"],
    "iquops-frps": ["tunnels", "instances"],
    "iquops-cert": ["certificates", "accounts", "instances"],
    "iquops-health": ["monitoring", "instances"],
    "iquops-deploy": ["deployments", "instances"],
  };
  const allowed = allowedTabs[pluginId] || ["extension", "instances"];
  if (a.tab === "frps" && pluginId !== "iquops-frps") throw Error("AUTOMATION_PAGE_INVALID");
  const tab =
    (legacySection
      ? "access"
      : a.tab === "frps"
        ? "instances"
        : pluginId === "iquops-health" && a.tab === "readiness"
          ? "monitoring"
          : a.tab) || allowed[0];
  if (!allowed.includes(tab) || !pages.plugins.tabs.includes(tab))
    throw Error("AUTOMATION_PAGE_INVALID");
  const search: Record<string, string> = { pluginId, tab };
  if (section) {
    const allowedSections =
      pluginId === "iquops-tinyslb" && tab === "access"
        ? ["applications", "redirects", "gateway"]
        : pluginId === "iquops-deploy" && tab === "deployments"
          ? ["source", "runtime", "container", "variables", "logs"]
          : pluginId === "iquops-deploy" && tab === "instances"
            ? ["jenkins-access"]
            : [];
    if (!allowedSections.includes(section)) throw Error("AUTOMATION_PAGE_INVALID");
    search.section = section;
    if (pluginId === "iquops-tinyslb" && section === "gateway") search.drawer = "install";
  }
  if (a.drawer) {
    if (
      !["install", "packages"].includes(a.drawer) ||
      (a.drawer === "packages" && a.instance) ||
      a.application ||
      a.deployment
    )
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    search.drawer = a.drawer;
  }
  if (instance) {
    search.instanceId = instance.id;
    search.serverId = instance.serverId;
  }
  const applications =
    (pluginId === "iquops-tinyslb" &&
      tab === "access" &&
      (!section || section === "applications")) ||
    (pluginId === "iquops-deploy" && tab === "deployments");
  if (a.application || a.deployment) {
    if (!applications || instance || !a.target) throw Error("AUTOMATION_ARGUMENT_INVALID");
    let applicationId = a.application;
    if (a.deployment) {
      const deployment = await readDeploymentIdentity(a.deployment);
      if (
        deployment.projectId !== a.target ||
        (applicationId && deployment.applicationId !== applicationId)
      )
        throw Error("AUTOMATION_ARGUMENT_INVALID");
      applicationId = deployment.applicationId;
      search.deploymentId = deployment.id;
    }
    await requireListed(`projects/${encodeURIComponent(a.target)}/applications`, applicationId);
    search.projectId = a.target;
    search.applicationId = applicationId;
  } else if (a.target) {
    const resource =
      instance || a.drawer === "install"
        ? { route: "servers", key: "serverId" }
        : applications
          ? { route: "projects", key: "projectId" }
          : tab === "tunnels"
            ? { route: "servers/tunnels", key: "tunnelId" }
            : tab === "certificates"
              ? { route: "secrets/certificates", key: "certificateId" }
              : pluginId === "iquops-cert" && tab === "accounts"
                ? { route: "platform/certificate-accounts", key: "accountId" }
                : { route: "servers", key: "serverId" };
    await requireListed(resource.route, a.target);
    search[resource.key] = a.target;
  }
  if (a.domain) {
    if (pluginId !== "iquops-cert") throw Error("AUTOMATION_ARGUMENT_INVALID");
    await requireListed("secrets/domains", a.domain);
    search.domainId = a.domain;
  }
  if (a.certificate) {
    if (pluginId !== "iquops-cert" || tab !== "certificates" || !instance)
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    const list = await fetchJson<{ items: { id: string; signingPluginInstanceId?: string }[] }>(
      "secrets/certificates",
    );
    if (
      !list.items.some(
        (item) => item.id === a.certificate && item.signingPluginInstanceId === instance.id,
      )
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    search.certificateId = a.certificate;
  }
  ensureAvailable();
  await router.navigate({ to: pages.plugins.path, search });
  await awaitUI(() => {
    const scope = liveControls.scopes.get("plugins")?.();
    return (
      scope?.facts?.pluginId === pluginId &&
      scope.tab === tab &&
      (!section || scope.facts.section === section) &&
      (!instance || scope.facts.instanceId === instance.id) &&
      (!a.drawer || scope.facts.drawer === a.drawer)
    );
  });
  if (a.deployment)
    await awaitUI(() => {
      const scope = liveControls.scopes.get(
        pluginId === "iquops-deploy" ? "application-detail" : "tinyslb-applications",
      )?.();
      return (
        scope?.target === a.deployment &&
        (pluginId !== "iquops-deploy" || !section || scope.tab === section)
      );
    });
}
