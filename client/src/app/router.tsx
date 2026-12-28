import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { workspacePages } from "@/contracts/pages";
import { fetchPluginInstances } from "@/features/plugins/api";
import {
  bundledWorkspace,
  bundledWorkspaceId,
  bundledWorkspaces,
  registeredTabs,
} from "@/features/plugins/workspace-registry";
import { isLegacyJenkinsPage, jenkinsAccessDestination } from "./jenkins-access-navigation";

import { RouteErrorPage } from "./RouteErrorPage";
import { ShellLayout } from "./shell";

const rootRoute = createRootRoute({
  component: ShellLayout,
  validateSearch: (search: Record<string, unknown>): { operationId?: string } => ({
    operationId: typeof search.operationId === "string" ? search.operationId : undefined,
  }),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.home.path,
  component: lazyRouteComponent(() => import("@/pages/home"), "HomePage"),
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.projects.path,
  validateSearch: (
    input: SearchSchemaInput & {
      projectId?: unknown;
      applicationId?: unknown;
      projectView?: unknown;
      projectTab?: unknown;
      applicationTab?: unknown;
      search?: unknown;
      appSearch?: unknown;
    },
  ) => ({
    projectId: typeof input.projectId === "string" ? input.projectId : undefined,
    applicationId: typeof input.applicationId === "string" ? input.applicationId : undefined,
    projectView: input.projectView === "overview" ? ("overview" as const) : undefined,
    projectTab:
      input.projectTab === "operations" ? ("operations" as const) : ("applications" as const),
    applicationTab:
      (["source", "config", "logs"] as const).find((value) => value === input.applicationTab) ??
      ("source" as const),
    search: typeof input.search === "string" ? input.search : "",
    appSearch: typeof input.appSearch === "string" ? input.appSearch : "",
  }),
  beforeLoad: ({ search, location }) => {
    // 资产页选择应用时也写入 source。只迁移原链接显式指定的业务页签与完整目标。
    const raw = location.search as Record<string, unknown>;
    const tab = raw.applicationTab;
    const deploymentId = typeof raw.deploymentId === "string" ? raw.deploymentId : undefined;
    if (!search.projectId || !(search.applicationId || deploymentId) || typeof tab !== "string")
      return;
    const gateway = tab === "routes";
    if (!gateway && !["config", "logs"].includes(tab) && !(tab === "source" && deploymentId))
      return;
    throw redirect({
      to: "/plugins",
      search: {
        pluginId: bundledWorkspaceId(gateway ? "access" : "deployments"),
        tab: gateway ? "access" : "deployments",
        section: gateway ? "applications" : tab,
        projectId: search.projectId,
        applicationId: search.applicationId,
        deploymentId,
        routeId: gateway && typeof raw.routeId === "string" ? raw.routeId : undefined,
        serviceSlotKey: typeof raw.serviceSlotKey === "string" ? raw.serviceSlotKey : undefined,
        operationId: search.operationId,
      },
      replace: true,
    });
  },
  component: lazyRouteComponent(() => import("@/pages/projects"), "ProjectsPage"),
});

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dashboard",
  beforeLoad: ({ search }) => {
    throw redirect({ to: workspacePages.home.path, search: { operationId: search.operationId } });
  },
});

export type ServersRouteSearch = {
  serverId?: string;
  pluginId?: string;
  instanceId?: string;
  tab?: string;
  resource?: "docker" | "swarm";
};

const serversRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.servers.path,
  validateSearch: (search: Record<string, unknown>): ServersRouteSearch => ({
    serverId: typeof search.serverId === "string" ? search.serverId : undefined,
    pluginId: typeof search.pluginId === "string" ? search.pluginId : undefined,
    instanceId: typeof search.instanceId === "string" ? search.instanceId : undefined,
    tab: typeof search.tab === "string" ? search.tab : undefined,
    resource:
      search.resource === "docker" || search.resource === "swarm" ? search.resource : undefined,
  }),
  beforeLoad: ({ search, location }) => {
    if (location.hash === "runtime")
      throw redirect({
        to: "/servers",
        search: { serverId: search.serverId, tab: "runtime", operationId: search.operationId },
        hash: "",
        replace: true,
      });
    if (search.tab === "plugins" || location.hash === "plugins")
      throw redirect({
        to: "/plugins",
        search:
          search.serverId || search.instanceId || search.pluginId
            ? { ...search, tab: "instances" }
            : { drawer: "packages", operationId: search.operationId },
        hash: "",
        replace: true,
      });
  },
  component: lazyRouteComponent(() => import("@/pages/servers"), "ServersPage"),
});

const swarmRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/swarm",
  validateSearch: (search: Record<string, unknown>) => ({
    serverId: typeof search.serverId === "string" ? search.serverId : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/servers",
      search: {
        tab: "runtime",
        resource: "swarm",
        serverId: search.serverId,
        operationId: search.operationId,
      },
      replace: true,
    });
  },
});

export type PluginsRouteSearch = {
  pluginId?: string;
  tab?: string;
  section?: string;
  serverId?: string;
  applicationId?: string;
  projectId?: string;
  instanceId?: string;
  tunnelId?: string;
  certificateId?: string;
  accountId?: string;
  domainId?: string;
  deploymentId?: string;
  routeId?: string;
  serviceSlotKey?: string;
  deploymentPanel?: string;
  gatewayPrefill?: string;
  drawer?: string;
};
const pluginsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.plugins.path,
  validateSearch: (search: Record<string, unknown>): PluginsRouteSearch =>
    Object.fromEntries(
      [
        "pluginId",
        "tab",
        "section",
        "serverId",
        "applicationId",
        "projectId",
        "instanceId",
        "tunnelId",
        "certificateId",
        "accountId",
        "domainId",
        "deploymentId",
        "routeId",
        "serviceSlotKey",
        "deploymentPanel",
        "gatewayPrefill",
        "drawer",
      ].map((key) => [key, typeof search[key] === "string" ? search[key] : undefined]),
    ),
  beforeLoad: async ({ search }) => {
    if (search.drawer === "environment")
      throw redirect({
        to: "/servers",
        search: {
          serverId: search.serverId,
          tab: "runtime",
          resource: undefined,
          operationId: search.operationId,
        },
        replace: true,
      });
    if (search.drawer === "packages") return;
    if (isLegacyJenkinsPage(search)) {
      const instances =
        search.instanceId || search.serverId ? await fetchPluginInstances() : { items: [] };
      const destination = jenkinsAccessDestination(search, instances.items);
      if (destination) throw redirect({ to: "/plugins", search: destination, replace: true });
    }
    const kind = bundledWorkspace(search.pluginId)?.kind;
    if ((!search.pluginId || kind === "tunnels") && search.tab === "frps")
      throw redirect({
        to: "/plugins",
        search: { ...search, pluginId: bundledWorkspaceId("tunnels"), tab: "instances" },
        replace: true,
      });
    if ((!search.pluginId || kind === "monitoring") && search.tab === "readiness")
      throw redirect({
        to: "/plugins",
        search: { ...search, pluginId: bundledWorkspaceId("monitoring"), tab: "monitoring" },
        replace: true,
      });
    if (
      (!search.pluginId || kind === "access") &&
      ["redirects", "gateway"].includes(search.tab ?? "")
    )
      throw redirect({
        to: "/plugins",
        search: {
          ...search,
          pluginId: bundledWorkspaceId("access"),
          tab: "access",
          section: search.tab,
        },
        replace: true,
      });
    // 无目标的普通插件首页仍保留用户选择。旧业务链接不能沿用上次打开的无关插件。
    if (!search.pluginId && !search.instanceId) {
      const { tab, operationId, ...target } = search;
      if (!tab && !Object.values(target).some(Boolean)) return;
      if (tab === "instances" && search.serverId) return;
      const matches =
        tab && tab !== "instances"
          ? bundledWorkspaces.filter((entry) => registeredTabs(entry.id).includes(tab))
          : [];
      throw redirect({
        to: "/plugins",
        search:
          matches.length === 1
            ? { ...search, pluginId: matches[0].id }
            : { drawer: "packages", operationId },
        replace: true,
      });
    }
  },
  component: lazyRouteComponent(() => import("@/pages/plugins"), "PluginsPage"),
});
const tunnelsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/tunnels",
  validateSearch: (search: Record<string, unknown>) => ({
    tunnelId: typeof search.tunnelId === "string" ? search.tunnelId : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/plugins",
      search: {
        pluginId: bundledWorkspaceId("tunnels"),
        tab: "tunnels",
        tunnelId: search.tunnelId,
        operationId: search.operationId,
      },
      replace: true,
    });
  },
});

const secretsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.secrets.path,
  validateSearch: (search: Record<string, unknown>): { assetId?: string } => ({
    assetId: typeof search.assetId === "string" ? search.assetId : undefined,
  }),
  component: lazyRouteComponent(() => import("@/pages/secrets"), "SecretsPage"),
});
const domainsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.domains.path,
  validateSearch: (search: Record<string, unknown>): { domainId?: string } => ({
    domainId: typeof search.domainId === "string" ? search.domainId : undefined,
  }),
  component: lazyRouteComponent(() => import("@/pages/domains"), "DomainsPage"),
});
const templatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages["application-templates"].path,
  component: lazyRouteComponent(
    () => import("@/pages/application-templates"),
    "ApplicationTemplatesPage",
  ),
});
const domainCertificatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/domain-certificates",
  validateSearch: (search: Record<string, unknown>) => ({
    certificateId: typeof search.certificateId === "string" ? search.certificateId : undefined,
    domainId: typeof search.domainId === "string" ? search.domainId : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/plugins",
      search: {
        pluginId: bundledWorkspaceId("certificates"),
        tab: "certificates",
        operationId: search.operationId,
        certificateId: search.certificateId,
        domainId: search.domainId,
      },
      replace: true,
    });
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.settings.path,
  beforeLoad: ({ location, search }) => {
    const operationId = search.operationId;
    if (location.hash === "domain-certificates")
      throw redirect({
        to: "/plugins",
        search: { pluginId: bundledWorkspaceId("certificates"), tab: "certificates", operationId },
        replace: true,
      });
    if (location.hash === "domains")
      throw redirect({ to: "/domains", search: { operationId }, replace: true });
    if (location.hash === "secrets")
      throw redirect({ to: "/secrets", search: { operationId }, replace: true });
    if (location.hash === "application-templates")
      throw redirect({ to: "/application-templates", search: { operationId }, replace: true });
    if (location.hash === "plugins")
      throw redirect({
        to: "/plugins",
        search: { drawer: "packages", operationId },
        replace: true,
      });
  },
  component: lazyRouteComponent(() => import("@/pages/settings"), "SettingsPage"),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  dashboardRoute,
  projectsRoute,
  serversRoute,
  swarmRoute,
  tunnelsRoute,
  pluginsRoute,
  secretsRoute,
  domainsRoute,
  templatesRoute,
  domainCertificatesRoute,
  settingsRoute,
]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultErrorComponent: RouteErrorPage,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
