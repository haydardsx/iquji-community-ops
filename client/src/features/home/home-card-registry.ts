import type { IqujiIconName } from "@iquji-community/web-icons";
import type { Domain, Project, SecretAsset, Server } from "@/contracts/types";
import { fetchDomains } from "@/features/domains/api";
import { fetchMonitoringProjects, fetchMonitoringServers } from "@/features/monitoring/api";
import {
  fetchPluginHomeCards,
  fetchPluginInstances,
  fetchPluginPackages,
} from "@/features/plugins/api";
import { fetchProjects } from "@/features/projects/api";
import { fetchSecretAssets } from "@/features/secrets/api";
import { fetchServers } from "@/features/servers/api";
import { fetchTunnels } from "@/features/tunnels/api";
import type { OpsMessageKey } from "@/shared/i18n";
import type { HomeCard, HomeCardItem, HomeCardStatus, HomeCardTarget } from "./home-card-types";

type Translator = (key: OpsMessageKey, values?: Record<string, string | number>) => string;

function item(id: string, label: string, target: HomeCardTarget, secondary?: string): HomeCardItem {
  return { id, label, secondary, target };
}

function platformCard(
  id: string,
  title: string,
  description: string,
  icon: IqujiIconName,
  defaultSize: HomeCard["defaultSize"],
  data: {
    value: string;
    label: string;
    summary?: string;
    items?: HomeCardItem[];
    status?: HomeCardStatus;
    target?: HomeCardTarget;
  },
): HomeCard {
  return {
    id,
    owner: "platform",
    title,
    description,
    icon,
    defaultSize,
    status: data.status ?? "ready",
    metric: { value: data.value, label: data.label },
    summary: data.summary,
    items: data.items ?? [],
    target: data.target,
  };
}

function pluginCard(
  id: string,
  pluginId: string,
  title: string,
  description: string,
  icon: IqujiIconName,
  defaultSize: HomeCard["defaultSize"],
  data: Parameters<typeof platformCard>[5],
): HomeCard {
  return {
    ...platformCard(id, title, description, icon, defaultSize, data),
    owner: "plugin",
    pluginId,
  };
}

function sortUpdated<T extends { updatedAt?: string | null }>(items: T[]) {
  const updatedAt = (value?: string | null) => {
    if (!value) return 0;
    const timestamp = Date.parse(value);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  };
  return [...items].sort((a, b) => updatedAt(b.updatedAt) - updatedAt(a.updatedAt)).slice(0, 5);
}

function assetCards(
  projects: Project[],
  servers: Server[],
  secrets: SecretAsset[],
  domains: Domain[],
  t: Translator,
): HomeCard[] {
  const onlineServers = servers.filter((server) => server.status === "online").length;
  return [
    platformCard("asset.secrets", t("home.secrets"), t("home.secretsDesc"), "key-round", "small", {
      value: String(secrets.length),
      label: t("home.assetsCount"),
      summary: t("home.assetUpdatedSummary"),
      target: { page: "secrets" },
      items: sortUpdated(secrets).map((secret) =>
        item(
          secret.id,
          secret.name,
          { page: "secrets", search: { assetId: secret.id } },
          secret.assetType,
        ),
      ),
    }),
    platformCard("asset.projects", t("home.projects"), t("home.projectsDesc"), "folder", "medium", {
      value: String(projects.length),
      label: t("home.assetsCount"),
      summary: t("home.assetUpdatedSummary"),
      target: { page: "projects" },
      items: sortUpdated(projects).map((project) =>
        item(project.id, project.name, { page: "projects", search: { projectId: project.id } }),
      ),
    }),
    platformCard("asset.domains", t("home.domains"), t("home.domainsDesc"), "globe", "small", {
      value: String(domains.length),
      label: t("home.assetsCount"),
      summary: t("home.assetUpdatedSummary"),
      target: { page: "domains" },
      items: sortUpdated(domains).map((domain) =>
        item(domain.id, domain.name, { page: "domains", search: { domainId: domain.id } }),
      ),
    }),
    platformCard("asset.servers", t("home.servers"), t("home.serversDesc"), "server", "medium", {
      value: `${onlineServers}/${servers.length}`,
      label: t("home.online"),
      summary: t("home.serverSummary", { online: onlineServers, total: servers.length }),
      target: { page: "servers" },
      status: servers.length > 0 && onlineServers < servers.length ? "warning" : "ready",
      items: sortUpdated(servers).map((server) =>
        item(
          server.id,
          server.name,
          { page: "servers", search: { serverId: server.id } },
          server.status ?? t("common.unknown"),
        ),
      ),
    }),
  ];
}

function pluginCards(
  projects: Awaited<ReturnType<typeof fetchMonitoringProjects>>["items"],
  monitoringServers: Awaited<ReturnType<typeof fetchMonitoringServers>>["items"],
  instances: Awaited<ReturnType<typeof fetchPluginInstances>>["items"],
  tunnels: Awaited<ReturnType<typeof fetchTunnels>>["items"],
  packages: Awaited<ReturnType<typeof fetchPluginPackages>>["items"],
  summaries: Awaited<ReturnType<typeof fetchPluginHomeCards>>["items"],
  t: Translator,
): HomeCard[] {
  const runningProjects = projects.filter((project) =>
    ["running", "success"].includes(project.status),
  ).length;
  const online = monitoringServers.filter((server) => server.connectionStatus === "online").length;
  const gateway = instances.filter((instance) => instance.pluginId === "iquops-tinyslb");
  const certificates = instances.filter((instance) => instance.pluginId === "iquops-cert");
  const tunnelInstances = instances.filter((instance) => instance.pluginId === "iquops-frps");
  const cards: HomeCard[] = [
    pluginCard(
      "plugin.iquops-deploy.summary",
      "iquops-deploy",
      t("home.deploy"),
      t("home.deployDesc"),
      "boxes",
      "medium",
      {
        value: String(runningProjects),
        label: t("home.running"),
        summary: t("home.pluginReadOnly"),
        target: { page: "projects" },
        items: projects
          .slice(0, 5)
          .map((project) =>
            item(
              project.projectId,
              project.projectName,
              { page: "projects", search: { projectId: project.projectId } },
              project.status,
            ),
          ),
      },
    ),
    pluginCard(
      "plugin.iquops-health.summary",
      "iquops-health",
      t("home.health"),
      t("home.healthDesc"),
      "activity",
      "medium",
      {
        value: `${online}/${monitoringServers.length}`,
        label: t("home.online"),
        summary: t("home.pluginReadOnly"),
        target: { page: "servers" },
        status: online < monitoringServers.length ? "warning" : "ready",
        items: monitoringServers
          .slice(0, 5)
          .map((server) =>
            item(
              server.serverId,
              server.serverName,
              { page: "servers", search: { serverId: server.serverId } },
              server.connectionStatus,
            ),
          ),
      },
    ),
    pluginCard(
      "plugin.iquops-tinyslb.summary",
      "iquops-tinyslb",
      t("home.gateway"),
      t("home.gatewayDesc"),
      "server-cog",
      "small",
      {
        value: String(gateway.length),
        label: t("home.instances"),
        summary: t("home.pluginReadOnly"),
        target: { page: "plugins", search: { pluginId: "iquops-tinyslb" } },
        items: gateway
          .slice(0, 5)
          .map((instance) =>
            item(
              instance.id,
              instance.pluginId,
              { page: "plugins", search: { pluginId: instance.pluginId, instanceId: instance.id } },
              instance.status,
            ),
          ),
      },
    ),
    pluginCard(
      "plugin.iquops-cert.summary",
      "iquops-cert",
      t("home.certificates"),
      t("home.certificatesDesc"),
      "shield",
      "small",
      {
        value: String(certificates.length),
        label: t("home.instances"),
        summary: t("home.pluginReadOnly"),
        target: { page: "plugins", search: { pluginId: "iquops-cert" } },
        items: certificates
          .slice(0, 5)
          .map((instance) =>
            item(
              instance.id,
              instance.pluginId,
              { page: "plugins", search: { pluginId: instance.pluginId, instanceId: instance.id } },
              instance.status,
            ),
          ),
      },
    ),
    pluginCard(
      "plugin.iquops-frps.summary",
      "iquops-frps",
      t("home.frps"),
      t("home.frpsDesc"),
      "link",
      "small",
      {
        value: String(tunnels.length || tunnelInstances.length),
        label: t(tunnels.length ? "home.tunnels" : "home.instances"),
        summary: t("home.pluginReadOnly"),
        target: { page: "plugins", search: { pluginId: "iquops-frps", tab: "tunnels" } },
        items: tunnels.slice(0, 5).map((tunnel) =>
          item(
            tunnel.id,
            tunnel.name,
            {
              page: "plugins",
              search: { pluginId: "iquops-frps", tab: "tunnels", tunnelId: tunnel.id },
            },
            tunnel.status,
          ),
        ),
      },
    ),
  ];
  const knownCards = new Set(cards.map((card) => card.id));
  for (const summary of summaries) {
    if (knownCards.has(summary.id)) continue;
    cards.push({
      id: summary.id,
      owner: "plugin",
      pluginId: summary.pluginId,
      title: summary.title,
      description: summary.description,
      icon: "boxes",
      defaultSize: summary.defaultSize,
      status: summary.status,
      metric: summary.metric
        ? { ...summary.metric, label: summary.metric.label || t("home.instances") }
        : undefined,
      summary: summary.summary ?? t("home.pluginReadOnly"),
      items: summary.items
        .slice(0, 5)
        .map((entry) =>
          item(
            entry.id,
            entry.label,
            entry.target ?? { page: "plugins", search: { pluginId: summary.pluginId } },
            entry.secondary,
          ),
        ),
      target: summary.target ?? { page: "plugins", search: { pluginId: summary.pluginId } },
    });
    knownCards.add(summary.id);
  }
  for (const pkg of packages.filter((item) => !item.builtin && item.manifest.homeCards?.length)) {
    for (const declaration of pkg.manifest.homeCards ?? []) {
      const id = `plugin.${pkg.manifest.id}.${declaration.id}`;
      if (knownCards.has(id)) continue;
      cards.push({
        id,
        owner: "plugin",
        pluginId: pkg.manifest.id,
        title: declaration.title,
        description: declaration.description,
        icon: "boxes",
        defaultSize: declaration.defaultSize,
        status: "unavailable",
        summary: t("home.pluginUnavailable"),
        items: [],
        target: { page: "plugins", search: { pluginId: pkg.manifest.id } },
      });
      knownCards.add(id);
    }
  }
  return cards;
}

export async function fetchHomeCards(t: Translator): Promise<HomeCard[]> {
  const [
    projects,
    servers,
    secrets,
    domains,
    monitoringProjects,
    monitoringServers,
    instances,
    tunnels,
    packages,
    summaries,
  ] = await Promise.all([
    fetchProjects(),
    fetchServers(),
    fetchSecretAssets(),
    fetchDomains(),
    fetchMonitoringProjects(),
    fetchMonitoringServers(),
    fetchPluginInstances(),
    fetchTunnels(),
    fetchPluginPackages(),
    fetchPluginHomeCards(),
  ]);
  return assetCards(projects.items, servers.items, secrets.items, domains.items, t).concat(
    pluginCards(
      monitoringProjects.items,
      monitoringServers.items,
      instances.items,
      tunnels.items,
      packages.items,
      summaries.items,
      t,
    ),
  );
}
