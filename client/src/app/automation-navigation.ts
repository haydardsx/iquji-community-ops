import type { PageID, PageCatalog as Pages } from "@/contracts/pages";
import {
  bundledWorkspace,
  bundledWorkspaceId,
  registeredTabs,
} from "@/features/plugins/workspace-registry";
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
    !scope?.facts ||
    bundledWorkspace(scope.facts.pluginId)?.kind !== "deployments" ||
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

// 部署表单须核对当前部署与所选标签页。
export function ensureAutomationFormTarget(target: string): string | undefined {
  const [id, requestedApplication] = target.split("/");
  if (
    [
      "application.source",
      "application.published-ports",
      "deployment.edit",
      "deployment.create",
    ].includes(id)
  ) {
    const workspace = liveControls.scopes.get("plugins")?.();
    const scope = liveControls.scopes.get(
      id === "deployment.create" ? "deployment-workspace" : "application-detail",
    )?.();
    const object = id === "deployment.create" ? scope?.facts?.applicationId : scope?.target;
    if (
      typeof object !== "string" ||
      !object ||
      !workspace ||
      bundledWorkspace(workspace.facts?.pluginId)?.kind !== "deployments" ||
      workspace.tab !== "deployments" ||
      (id !== "deployment.create" && workspace.target !== object) ||
      (id === "application.source" && scope?.tab !== "source") ||
      (id === "application.published-ports" && scope?.tab !== "config") ||
      (requestedApplication && requestedApplication !== object)
    )
      throw Error("AUTOMATION_OBJECT_REQUIRED");
    return object;
  }
}

// 只展开已核对目标的配置分区，避免进入编辑状态或改变草稿。
export async function revealDeploymentPanel(id: string, panel: "runtime" | "container") {
  const current = () =>
    Array.from(
      document.querySelectorAll<HTMLDetailsElement>(
        'details[data-deployment-panel="deployment.runtime"]',
      ),
    ).find((element) => element.getAttribute("data-ops-guide-deployment") === id);
  await awaitUI(() => Boolean(current()));
  const advanced = current();
  if (!advanced) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  advanced.open = true;
  if (panel === "runtime") return advanced;
  const drawer = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-ops-container-deployment]")).find(
      (element) => element.getAttribute("data-ops-container-deployment") === id,
    );
  if (!drawer()) {
    const open = advanced.querySelector<HTMLButtonElement>(
      '[data-ops-guide-open="deployment.container.edit"]',
    );
    if (!open || open.disabled || current() !== advanced)
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    open.click();
  }
  await awaitUI(() => Boolean(drawer()));
  const section = drawer();
  if (!section || current() !== advanced) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  return section;
}

export async function prepareAutomationForm(target: string) {
  const id = ensureAutomationFormTarget(target);
  if (id && target === "application.published-ports" && !liveControls.openers.has(target)) {
    await revealDeploymentPanel(id, "container");
    await awaitUI(() => liveControls.openers.has(target));
    if (id !== ensureAutomationFormTarget(target)) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  }
  return id;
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
    const plugin = bundledWorkspaceId("tunnels");
    if (!plugin) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    if (
      a.plugin ||
      a.drawer ||
      a.instance ||
      a.section ||
      a.application ||
      a.deployment ||
      a.domain ||
      a.certificate
    )
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    if (a.tab && (!a.target || !["overview", "probe", "history", "config"].includes(a.tab)))
      throw Error("AUTOMATION_PAGE_INVALID");
    await navigatePluginPage(
      { page: "plugins", plugin, tab: "tunnels", target: a.target },
      pages,
      ensureAvailable,
    );
    if (a.tab) {
      const read = liveControls.scopes.get("tunnels-detail");
      if (!read || read().target !== a.target) throw Error("AUTOMATION_OBJECT_REQUIRED");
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
      servers: { route: "servers?view=asset", key: "serverId" },
      projects: { route: "projects", key: "projectId" },
      domains: { route: "secrets/domains?view=asset" },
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
  if (a.tab && page === "servers") search.tab = a.tab;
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

type NavigationPackage = {
  id: string;
  builtin: boolean;
  choice?: string;
  manifest: { id: string; capabilities: string[] };
};
type NavigationInstance = { id: string; pluginId: string; serverId: string; packageId: string };

function enabledPackage(item: NavigationPackage) {
  if (item.choice) return false;
  const workspace = bundledWorkspace(item.manifest.id);
  return workspace
    ? item.builtin === true && item.manifest.capabilities?.includes(workspace.capability)
    : item.builtin === false;
}

function legacyPluginId(a: Args) {
  if (
    ["gateway", "redirects"].includes(a.tab) ||
    (a.section === "jenkins" && (!a.tab || a.tab === "access"))
  )
    return bundledWorkspaceId("access");
  if (a.tab === "jenkins") return bundledWorkspaceId("deployments");
  if (a.tab === "frps") return bundledWorkspaceId("tunnels");
  if (a.tab === "readiness") return bundledWorkspaceId("monitoring");
}

async function navigatePluginPage(a: Args, pages: Pages, ensureAvailable: () => void) {
  if (a.drawer === "environment" || a.drawer === "packages") {
    if (
      a.application ||
      a.deployment ||
      a.instance ||
      a.plugin ||
      a.domain ||
      a.certificate ||
      a.section ||
      a.tab ||
      (a.drawer === "packages" && a.target)
    )
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    if (a.target) await requireListed("servers?view=asset", a.target);
    ensureAvailable();
    await router.navigate({
      to: pages.plugins.path,
      search: { drawer: a.drawer, serverId: a.target || undefined },
    });
    await awaitUI(() => liveControls.scopes.get("plugins")?.().facts?.drawer === a.drawer);
    return;
  }
  const packages = await fetchJson<{ items: NavigationPackage[] }>("platform/plugins");
  const instances = await fetchJson<{ items: NavigationInstance[] }>("platform/plugin-instances");
  const active = packages.items.filter(enabledPackage);
  const available = (id: string, owner?: NavigationInstance) =>
    active.some(
      (pkg) =>
        pkg.manifest.id === id && (!owner || (owner.pluginId === id && owner.packageId === pkg.id)),
    );
  let instance = a.instance ? instances.items.find((item) => item.id === a.instance) : undefined;
  if (a.instance && !instance) throw Error("AUTOMATION_OBJECT_DELETED");
  if (instance && a.target !== instance.serverId) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  // 旧的实例列表引导只带服务器。多个候选时不能用工作区偏好或目录顺序猜测目标。
  if (!a.plugin && !instance && a.tab === "instances" && a.target && !a.drawer && !a.section) {
    const matches = instances.items.filter(
      (item) => item.serverId === a.target && available(item.pluginId, item),
    );
    if (matches.length !== 1) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    instance = matches[0];
  }
  let pluginId = a.plugin || instance?.pluginId || legacyPluginId(a);
  if (!pluginId) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  if (!available(pluginId, instance)) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  if (
    (a.tab === "jenkins" && a.section && a.section !== "jenkins") ||
    (a.section === "jenkins" && a.tab && !["access", "jenkins"].includes(a.tab))
  )
    throw Error("AUTOMATION_ARGUMENT_INVALID");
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
    a = {
      ...a,
      plugin: pluginId,
      tab: jenkins.tab,
      section: jenkins.section,
      target: jenkins.serverId ?? "",
      instance: jenkins.instanceId ?? "",
    };
    instance = instances.items.find((item) => item.id === a.instance);
    if (!available(pluginId, instance)) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  }
  const kind = bundledWorkspace(pluginId)?.kind;
  const legacySection = kind === "access" && ["redirects", "gateway"].includes(a.tab) ? a.tab : "";
  if (legacySection && a.section && a.section !== legacySection)
    throw Error("AUTOMATION_ARGUMENT_INVALID");
  const section = a.section || legacySection;
  const allowed = registeredTabs(pluginId);
  if (a.tab === "frps" && kind !== "tunnels") throw Error("AUTOMATION_PAGE_INVALID");
  const tab =
    (legacySection
      ? "access"
      : a.tab === "frps"
        ? "instances"
        : kind === "monitoring" && a.tab === "readiness"
          ? "monitoring"
          : a.tab) || allowed[0];
  if (!allowed.includes(tab) || !pages.plugins.tabs.includes(tab))
    throw Error("AUTOMATION_PAGE_INVALID");
  const search: Record<string, string> = { pluginId, tab };
  if (section) {
    const allowedSections =
      kind === "access" && tab === "access"
        ? ["applications", "redirects", "gateway"]
        : kind === "deployments" && tab === "deployments"
          ? ["source", "config", "logs"]
          : kind === "deployments" && tab === "instances"
            ? ["jenkins-access"]
            : [];
    if (!allowedSections.includes(section)) throw Error("AUTOMATION_PAGE_INVALID");
    search.section = section;
  }
  if (a.drawer) {
    if (a.drawer !== "install" || a.application || a.deployment)
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    search.drawer = a.drawer;
  }
  if (instance) {
    search.instanceId = instance.id;
    search.serverId = instance.serverId;
  }
  const applications = kind === "deployments" && tab === "deployments";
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
              : kind === "certificates" && tab === "accounts"
                ? { route: "platform/certificate-accounts", key: "accountId" }
                : { route: "servers", key: "serverId" };
    await requireListed(resource.route, a.target);
    search[resource.key] = a.target;
  }
  if (a.domain) {
    if (kind !== "certificates") throw Error("AUTOMATION_ARGUMENT_INVALID");
    await requireListed("secrets/domains", a.domain);
    search.domainId = a.domain;
  }
  if (a.certificate) {
    if (kind !== "certificates" || tab !== "certificates" || !instance)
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
      const scope = liveControls.scopes.get("deployment-workspace")?.();
      return scope?.target === a.deployment && (!section || scope.facts?.section === section);
    });
}
