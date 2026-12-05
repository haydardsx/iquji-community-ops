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
import { isLegacyJenkinsPage, jenkinsAccessDestination } from "./jenkins-access-navigation";

import { RouteErrorPage } from "./RouteErrorPage";
import { ShellLayout } from "./shell";

const rootRoute = createRootRoute({
  component: ShellLayout,
  validateSearch: (search: Record<string, unknown>): { operationId?: string } => ({
    operationId: typeof search.operationId === "string" ? search.operationId : undefined,
  }),
});

export type MonitoringRouteSearch = {
  tab?: "projects" | "servers" | "swarm";
};

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.home.path,
  validateSearch: (search: Record<string, unknown>): MonitoringRouteSearch => ({
    tab: (["projects", "servers", "swarm"] as const).find((t) => t === search.tab) ?? "projects",
  }),
  component: lazyRouteComponent(() => import("@/pages/monitoring"), "MonitoringPage"),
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
      (["source", "runtime", "container", "variables", "logs"] as const).find(
        (value) => value === input.applicationTab,
      ) ?? ("source" as const),
    search: typeof input.search === "string" ? input.search : "",
    appSearch: typeof input.appSearch === "string" ? input.appSearch : "",
  }),
  beforeLoad: ({ search, location }) => {
    if ((location.search as { applicationTab?: string }).applicationTab === "routes")
      throw redirect({
        to: "/plugins",
        search: {
          pluginId: "iquops-tinyslb",
          tab: "access",
          projectId: search.projectId,
          applicationId: search.applicationId,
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
  tab?: string;
};

const serversRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.servers.path,
  validateSearch: (search: Record<string, unknown>): ServersRouteSearch => ({
    serverId: typeof search.serverId === "string" ? search.serverId : undefined,
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  beforeLoad: ({ search, location }) => {
    if (search.tab === "runtime" || location.hash === "runtime")
      throw redirect({
        to: "/servers",
        search: { serverId: search.serverId, operationId: search.operationId },
        hash: "",
        replace: true,
      });
    if (search.tab === "plugins" || location.hash === "plugins")
      throw redirect({
        to: "/plugins",
        search: { serverId: search.serverId, tab: "instances", operationId: search.operationId },
        replace: true,
      });
  },
  component: lazyRouteComponent(() => import("@/pages/servers"), "ServersPage"),
});

const swarmRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/swarm",
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/servers", search: { operationId: search.operationId } });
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
        "drawer",
      ].map((key) => [key, typeof search[key] === "string" ? search[key] : undefined]),
    ),
  beforeLoad: async ({ search }) => {
    if (isLegacyJenkinsPage(search)) {
      const instances =
        search.instanceId || search.serverId ? await fetchPluginInstances() : { items: [] };
      const destination = jenkinsAccessDestination(search, instances.items);
      if (destination) throw redirect({ to: "/plugins", search: destination, replace: true });
    }
    if (search.pluginId === "iquops-frps" && search.tab === "frps")
      throw redirect({
        to: "/plugins",
        search: { ...search, tab: "instances" },
        replace: true,
      });
    if (
      (!search.pluginId || search.pluginId === "iquops-tinyslb") &&
      ["redirects", "gateway"].includes(search.tab ?? "")
    )
      throw redirect({
        to: "/plugins",
        search: { ...search, pluginId: "iquops-tinyslb", tab: "access", section: search.tab },
        replace: true,
      });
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
        pluginId: "iquops-frps",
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
  component: lazyRouteComponent(() => import("@/pages/secrets"), "SecretsPage"),
});
const domainsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: workspacePages.domains.path,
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
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/plugins",
      search: { pluginId: "iquops-cert", tab: "certificates", operationId: search.operationId },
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
        search: { pluginId: "iquops-cert", tab: "certificates", operationId },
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
