import type { PageCatalog, PageID } from "@/contracts/pages";
import type { PluginInstance } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import {
  beginActionGuide,
  endActionGuide,
  guideLocation,
  guideOwnsForm,
  showActionGuide,
} from "@/shared/tutorial/action-guide-state";
import { tutorialActive } from "@/shared/tutorial/controller";
import {
  type Args,
  type Context,
  type Editing,
  free,
  result,
  selectedTab,
  tagged,
  visible,
} from "./action-guide-context";
import {
  awaitUI,
  ensureAutomationFormTarget,
  jenkinsAutomationParent,
  navigateAutomationPage,
  readDeploymentIdentity,
  visibleDialog,
} from "./automation-navigation";
import { certificateAccountGuide } from "./certificate-account-guide";
import { certificateHandoverGuide } from "./certificate-handover-guide";
import { certificatePluginGuide } from "./certificate-signing-guide";
import { domainCertificateGuide } from "./domain-certificate-guide";
import { isLegacyJenkinsPage } from "./jenkins-access-navigation";
import { monitoringRebindGuide } from "./monitoring-rebind-guide";
import {
  existingPluginMaintenanceGuide,
  locatePluginMaintenance,
} from "./plugin-maintenance-guide";
import { releaseCheckGuide } from "./release-check-guide";
import { secretTagGuide } from "./secret-tag-guide";
import { sharedEnvironmentGuide } from "./shared-environment-guide";
import { tunnelCreateGuide } from "./tunnel-guide";

async function pageOpen({ a, pages }: Context) {
  free();
  await navigateAutomationPage(a, pages, free);
  const managesInstances =
    a.page === "plugins" &&
    (a.drawer === "install" ||
      a.drawer === "packages" ||
      ["instances", "cluster", "frps"].includes(a.tab) ||
      isLegacyJenkinsPage({ pluginId: a.plugin, tab: a.tab, section: a.section }));
  if (managesInstances)
    await awaitUI(() =>
      Boolean(
        tagged(
          "data-ops-guide-action",
          a.drawer === "packages" ? "plugin.packages" : "plugin.install-list",
        ),
      ),
    );
  const pluginDrawer =
    a.page === "plugins"
      ? tagged(
          "data-ops-guide-action",
          a.drawer === "packages" ? "plugin.packages" : "plugin.install-list",
        )
      : null;
  if (pluginDrawer) {
    free(pluginDrawer.closest('[role="dialog"]'));
    return result(pluginDrawer, "page");
  }
  const asset =
    ["domains", "secrets"].includes(a.page) && a.target
      ? tagged("data-ops-guide-object", a.target)
      : undefined;
  free(asset?.closest('[role="dialog"]'));
  if (asset) return result(asset, "page");
  if (a.page === "plugins" && !a.tab)
    return result(tagged("data-ops-guide-control", "plugins.plugin"), "page");
  if (a.page === "plugins" && a.section)
    return result(
      a.plugin === "iquops-deploy"
        ? selectedTab('.ops-application-page__tabs [role="tab"][aria-selected="true"]')
        : tagged("data-ops-guide-tab", a.section),
      "page",
    );
  if (a.page === "plugins" && a.tab === "frps")
    return result(tagged("data-ops-guide-tab", "instances"), "page");
  if (a.tab) {
    if (a.page === "settings") return result(tagged("data-ops-guide-category", a.tab), "page");
    if (a.page === "home" || a.page === "plugins")
      return result(tagged("data-ops-guide-tab", a.tab), "page");
    if (a.application)
      return result(
        selectedTab('.ops-application-page__tabs [role="tab"][aria-selected="true"]'),
        "page",
      );
    if (a.page === "servers") return result(tagged("data-ops-guide-tab", "overview"), "page");
    if (a.page === "tunnels") {
      const panel = "tunnel-tab-panel";
      return result(
        selectedTab(`[role="tab"][aria-controls="${panel}"][aria-selected="true"]`),
        "page",
      );
    }
  }
  if (a.target || a.application || a.deployment || a.tab) {
    const object = () =>
      tagged(
        "data-ops-guide-object",
        a.deployment ||
          a.application ||
          a.target ||
          liveControls.scopes.get(a.page)?.().target ||
          "",
      );
    await awaitUI(() => Boolean(object()));
    free();
    return result(object(), "page");
  }
  return result(selectedTab('nav button[aria-current="page"]'), "page");
}
async function pageControl({ a, pages }: Context) {
  free();
  if (a.target === "home" && !liveControls.scopes.has("home"))
    await navigateAutomationPage({ page: "home" }, pages, free);
  if (a.target === "appearance" && !liveControls.scopes.has("appearance"))
    await navigateAutomationPage({ page: "settings", tab: "appearance" }, pages, free);
  free();
  const fields = liveControls.scopes.get(a.target)?.().controls;
  if (!fields || !Object.hasOwn(fields, a.field)) throw Error("AUTOMATION_FIELD_UNAVAILABLE");
  return result(tagged("data-ops-guide-control", `${a.target}.${a.field}`), "control");
}
const formPages: Record<string, PageID> = {
  project: "projects",
  application: "projects",
  server: "servers",
  tunnel: "plugins",
  deployment: "plugins",
};
async function formOpen({ a, pages }: Context) {
  if (a.target?.startsWith("server.jenkins.")) {
    const [form, serverId, extra] = a.target.split("/");
    if (!["server.jenkins.bind", "server.jenkins.unbind"].includes(form) || !serverId || extra)
      throw Error("AUTOMATION_ARGUMENT_INVALID");
    const scope = liveControls.scopes.get("plugins")?.();
    const selected =
      scope?.facts?.pluginId === "iquops-deploy" &&
      scope.target === serverId &&
      scope.facts.drawer === "install";
    const panel = () => tagged("data-ops-guide-action", "plugin.install-list");
    free(selected ? panel()?.closest('[role="dialog"]') : undefined);
    if (!selected)
      await navigateAutomationPage(
        {
          page: "plugins",
          plugin: "iquops-deploy",
          tab: "instances",
          section: "jenkins-access",
          target: serverId,
        },
        pages,
        free,
      );
    await awaitUI(() => Boolean(panel()));
    free(jenkinsAutomationParent(a.target));
    if (liveControls.scopes.get("plugins")?.().target !== serverId)
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    await awaitUI(() => liveControls.openers.has(a.target));
    return result(
      tagged("data-ops-guide-open", a.target, panel()) ??
        tagged("data-ops-guide-open", `server.jenkins.bind/${serverId}`, panel()),
      "open",
    );
  }
  free();
  const gatewayApplication = ensureAutomationFormTarget(a.target);
  const page = formPages[a.target?.split(".")[0]];
  if (!page) throw Error("AUTOMATION_FORM_UNAVAILABLE");
  if (a.target?.startsWith("tunnel."))
    await navigateAutomationPage(
      { page: "plugins", plugin: "iquops-frps", tab: "tunnels" },
      pages,
      free,
    );
  else if (!gatewayApplication && !liveControls.scopes.has(page))
    await navigateAutomationPage({ page }, pages, free);
  free();
  if (!liveControls.openers.has(a.target)) throw Error("AUTOMATION_FORM_UNAVAILABLE");
  const opener = tagged("data-ops-guide-open", a.target);
  if (opener)
    return result(opener, opener.hasAttribute("data-ops-guide-field") ? "inlineForm" : "open");
  return result(tagged("data-ops-guide-menu", a.target), "openMenu");
}
function formControl({ a, owner, editing }: Context) {
  const id = a.target?.split("/")[0];
  const read = liveControls.forms.get(id);
  if (
    !read ||
    read().target !== a.target ||
    !(
      guideOwnsForm(owner, read) ||
      (editing?.client === owner && editing.read === read && editing.target === a.target)
    )
  )
    throw Error("AUTOMATION_DRAFT_ACTIVE");
  const body = tagged("data-ops-guide-form", id);
  if (!body) throw Error("AUTOMATION_FORM_UNAVAILABLE");
  const dialog = body.closest('[role="dialog"]');
  if (visibleDialog(dialog)) throw Error("AUTOMATION_DRAFT_ACTIVE");
  if (a.action === "form_fill") {
    if (read().manualFields?.includes(a.field))
      return result(tagged("data-ops-guide-field", a.field, body), "manualPassword");
    if (!Object.hasOwn(read().fields, a.field)) throw Error("AUTOMATION_FIELD_UNAVAILABLE");
    return result(tagged("data-ops-guide-field", a.field, body), "fill");
  }
  const command = a.action === "form_submit" ? "submit" : "close";
  const marker = tagged("data-ops-guide-command", command, dialog || body);
  return result(marker?.closest<HTMLElement>("button") || marker, command);
}
const appTabs: Record<string, string> = {
  application_release: "source",
  application_restart: "runtime",
  application_generations: "runtime",
  application_generation_cleanup: "runtime",
  application_generation_recover: "runtime",
  application_log_configure: "container",
  application_logs: "logs",
};
async function appAction({ a, pages }: Context) {
  free();
  if (!a.target || (a.action === "application_logs" && a.task && !a.slot))
    throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  const deployment = await readDeploymentIdentity(a.target);
  free();
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-deploy",
      target: deployment.projectId,
      application: deployment.applicationId,
      deployment: deployment.id,
      tab: "deployments",
      section: appTabs[a.action],
    },
    pages,
    free,
  );
  free();
  if (a.action === "application_logs") {
    if (!a.slot) return result(tagged("data-ops-guide-action", "log_slot"), "logSlot");
    const { locateApplicationLog } = await import("@/features/projects/application-log-guide");
    locateApplicationLog(a.target, a.slot, a.task);
    await awaitUI(() => {
      const button = tagged("data-ops-guide-action", a.action);
      return (
        button?.dataset.opsGuideSlot === a.slot &&
        (!a.task || button?.dataset.opsGuideTask === a.task)
      );
    });
  }
  free();
  return result(tagged("data-ops-guide-action", a.action), a.action);
}
async function deploymentGuide({ a, pages }: Context) {
  if (!deploymentControl(a.target, "server_deployments")) {
    free();
    if (liveControls.scopes.get("servers")?.().target !== a.target) {
      await navigateAutomationPage({ page: "servers", target: a.target }, pages, free);
    }
    free();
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
async function pluginGuide({ a, pages }: Context) {
  const existing = await existingPluginMaintenanceGuide(a);
  if (existing) return existing;
  free();
  if (a.action === "plugin_invoke" && a.instance) {
    const instances = await fetchJson<{
      items: { id: string; pluginId: string; serverId: string }[];
    }>("platform/plugin-instances");
    const instance = instances.items.find((item) => item.id === a.instance);
    if (instance?.pluginId === "iquops-cert") return certificatePluginGuide(a, pages);
  }
  const catalog = ["plugin_packages", "plugin_import", "plugin_remove_package"].includes(a.action);
  let plugin: string | undefined = a.plugin;
  if (!catalog && a.package) {
    const packages = await fetchJson<{ items: { id: string; manifest: { id: string } }[] }>(
      "platform/plugins",
    );
    plugin = packages.items.find((item) => item.id === a.package)?.manifest.id;
    if (!plugin) throw Error("AUTOMATION_OBJECT_DELETED");
  }
  const installing = a.action === "plugin_install";
  if (installing && a.instance) {
    const instances = await fetchJson<{ items: PluginInstance[] }>("platform/plugin-instances");
    const instance = instances.items.find((item) => item.id === a.instance);
    if (
      !instance ||
      instance.serverId !== a.target ||
      instance.pluginId !== plugin ||
      instance.packageId !== a.package ||
      !instance.canRetryInstall
    )
      throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  }
  await navigateAutomationPage(
    catalog
      ? { page: "plugins", drawer: "packages" }
      : {
          page: "plugins",
          target: a.target,
          instance: a.instance,
          plugin: a.action === "gateway_health" ? "iquops-tinyslb" : plugin || "",
          tab: a.action === "gateway_health" ? "access" : "instances",
          section: a.action === "gateway_health" ? "gateway" : "",
          drawer: installing || a.action === "gateway_health" ? "install" : "",
        },
    pages,
    free,
  );
  if (a.action !== "gateway_health")
    await awaitUI(() =>
      Boolean(tagged("data-ops-guide-action", catalog ? "plugin.packages" : "plugin.install-list")),
    );
  const panel = catalog
    ? tagged("data-ops-guide-action", "plugin.packages")
    : tagged("data-ops-guide-action", "plugin.install-list");
  const drawer = panel?.closest('[role="dialog"]');
  free(drawer);
  if (a.action === "gateway_health") {
    await awaitUI(() => Boolean(tagged("data-ops-guide-action", "plugin.gateway-health")));
    return result(tagged("data-ops-guide-action", "plugin.gateway-health"), "pluginOperation");
  }
  if (!catalog && a.package) {
    const scopeId = installing ? "plugin-install" : "plugin-instances";
    await awaitUI(() => liveControls.scopes.get(scopeId)?.().facts?.ready === true);
    free(drawer);
    liveControls.scopes.get(scopeId)?.().controls?.package.run(a.package);
    await awaitUI(() => {
      const scope = liveControls.scopes.get(scopeId)?.();
      return installing
        ? scope?.controls?.package.value === a.package
        : scope?.facts?.packageId === a.package;
    });
  }
  const suffix = a.action.replace("plugin_", "").replace("_", "-");
  if (catalog) {
    if (a.action === "plugin_remove_package") {
      await awaitUI(() => liveControls.scopes.get("plugin-packages")?.().facts?.ready === true);
      free(drawer);
      liveControls.scopes.get("plugin-packages")?.().controls?.details.run(a.target);
      await awaitUI(() => Boolean(tagged("data-ops-guide-package", a.target)));
      const remove = tagged("data-ops-guide-package", a.target);
      free(
        [drawer, remove?.closest('[role="dialog"]')].filter((item): item is Element =>
          Boolean(item),
        ),
      );
      return result(remove, "pluginOperation");
    }
    await awaitUI(() => Boolean(tagged("data-ops-guide-action", `plugin.${suffix}`)));
    return result(tagged("data-ops-guide-action", `plugin.${suffix}`), "pluginOperation");
  }
  if (installing) {
    await awaitUI(() => liveControls.scopes.get("plugin-install")?.().facts?.ready === true);
    const server = panel && tagged("data-ops-guide-object", a.target, panel);
    const target =
      server && (a.instance ? tagged("data-ops-guide-object", a.instance, server) : server);
    free(drawer);
    return result(
      target && tagged("data-ops-guide-action", "plugin.install", target),
      "pluginOperation",
    );
  }
  if (a.action === "plugin_instances") {
    await awaitUI(() => Boolean(tagged("data-ops-guide-action", "plugin.instances")));
    return result(tagged("data-ops-guide-action", "plugin.instances"), "pluginOperation");
  }
  if (!a.instance) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  await awaitUI(() => Boolean(tagged("data-ops-guide-object", a.instance)));
  const scope = tagged("data-ops-guide-object", a.instance);
  if (!scope) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  if (a.action === "plugin_invoke") {
    const extension = tagged("data-ops-guide-instance", a.instance);
    const control =
      extension && a.pluginAction
        ? tagged("data-ops-plugin-action", a.pluginAction, extension)
        : null;
    return result(
      control || tagged("data-ops-guide-action", "plugin.extension", scope),
      "pluginOperation",
    );
  }
  return (
    locatePluginMaintenance(a, scope) ??
    result(tagged("data-ops-guide-action", `plugin.${suffix}`, scope), "pluginOperation")
  );
}
async function templateGuide({ a, pages }: Context) {
  free();
  if (!a.target || !a.template) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  const asset = await fetchJson<{ id: string }>(
    `projects/applications/${encodeURIComponent(a.target)}`,
  );
  if (asset.id !== a.target) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  await navigateAutomationPage({ page: "application-templates" }, pages, free);
  await awaitUI(() => liveControls.scopes.get("application-templates")?.().facts?.ready === true);
  free();
  const scope = liveControls.scopes.get("application-templates");
  if (!scope?.().controls?.target) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  scope().controls?.target.run(a.target);
  await awaitUI(() => scope().controls?.target.value === a.target);
  const button = Array.from(document.querySelectorAll<HTMLElement>("[data-ops-guide-action]")).find(
    (el) =>
      el.getAttribute("data-ops-guide-action") === "template.install" &&
      el.getAttribute("data-ops-guide-object") === a.template &&
      visible(el),
  );
  free();
  return result(button, "open");
}

async function deploymentAssetGuide({ a, pages }: Context) {
  free();
  if (!a.target) throw Error("AUTOMATION_ARGUMENT_REQUIRED");
  const isDeployment = a.action === "deployment_get";
  const item = isDeployment
    ? await readDeploymentIdentity(a.target)
    : await fetchJson<{ id: string; projectId: string }>(
        `projects/applications/${encodeURIComponent(a.target)}`,
      );
  if (item.id !== a.target || !item.projectId) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
  const applicationId =
    "applicationId" in item && typeof item.applicationId === "string"
      ? item.applicationId
      : item.id;
  await navigateAutomationPage(
    {
      page: "plugins",
      plugin: "iquops-deploy",
      tab: "deployments",
      target: item.projectId,
      application: applicationId,
      ...(isDeployment ? { deployment: item.id } : {}),
    },
    pages,
    free,
  );
  const anchor = () =>
    isDeployment
      ? tagged("data-ops-guide-object", item.id)
      : tagged("data-ops-guide-application", item.id);
  await awaitUI(() => Boolean(anchor()));
  free();
  return result(anchor(), "page");
}

export const guideHandlers = {
  release_check: releaseCheckGuide,
  monitoring_agent_rebind_preview: monitoringRebindGuide,
  monitoring_agent_rebind: monitoringRebindGuide,
  certificate_accounts: certificateAccountGuide,
  certificate_account_save: certificateAccountGuide,
  certificate_account_delete: certificateAccountGuide,
  certificate_handover_preview: certificateHandoverGuide,
  certificate_handover: certificateHandoverGuide,
  domain_certificate_bind: domainCertificateGuide,
  tunnel_create: tunnelCreateGuide,
  tunnel_preview: tunnelCreateGuide,
  server_shared_environment: sharedEnvironmentGuide,
  deployment_list: deploymentAssetGuide,
  deployment_get: deploymentAssetGuide,
  template_install: templateGuide,
  template_install_preview: templateGuide,
  secret_tags: secretTagGuide,
  secret_tag_save: secretTagGuide,
  secret_tag_delete: secretTagGuide,
  gateway_health: pluginGuide,
  plugin_packages: pluginGuide,
  plugin_instances: pluginGuide,
  plugin_import: pluginGuide,
  plugin_remove_package: pluginGuide,
  plugin_install: pluginGuide,
  plugin_configure: pluginGuide,
  plugin_start: pluginGuide,
  plugin_stop: pluginGuide,
  plugin_upgrade: pluginGuide,
  plugin_uninstall: pluginGuide,
  plugin_invoke: pluginGuide,

  server_deployments: deploymentGuide,
  server_deployments_refresh: deploymentGuide,
  server_deployment_adopt: deploymentGuide,
  page_open: pageOpen,
  page_control: pageControl,
  form_open: formOpen,
  form_fill: formControl,
  form_close: formControl,
  form_submit: formControl,
  application_release: appAction,
  application_restart: appAction,
  application_generations: appAction,
  application_generation_cleanup: appAction,
  application_generation_recover: appAction,
  application_log_configure: appAction,
  application_logs: appAction,
};
export async function guideAction(
  a: Args,
  pages: PageCatalog,
  owner: string,
  author: string,
  editing?: Editing,
) {
  if (!Object.hasOwn(guideHandlers, a.action)) throw Error("AUTOMATION_COMMAND_UNKNOWN");
  if (tutorialActive()) throw Error("AUTOMATION_TUTORIAL_ACTIVE");
  beginActionGuide(owner);
  try {
    const { anchor, hint } = await guideHandlers[a.action as keyof typeof guideHandlers]({
      a,
      pages,
      owner,
      editing,
    });
    const target = a.target || a.page;
    anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
    showActionGuide({
      action: a.action,
      target,
      owner,
      author,
      anchor,
      hint,
      location: guideLocation(a.action, target),
    });
    await awaitUI(
      () =>
        !!Array.from(document.querySelectorAll<HTMLElement>("[data-ops-action-card]")).find(
          visible,
        ),
    );
    endActionGuide(true);
    return {
      action: a.action,
      target,
      located: true,
      executed: false,
      hint,
      page: Object.entries(pages).find(([, page]) => page.path === window.location.pathname)?.[0],
    };
  } catch (error) {
    endActionGuide();
    throw error;
  }
}
