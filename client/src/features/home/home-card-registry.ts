import type { Domain, Project, SecretAsset, Server } from "@/contracts/types";
import { fetchDomainAssets } from "@/features/domains/api";
import {
  fetchPluginHomeCards,
  fetchPluginInstances,
  fetchPluginPackages,
} from "@/features/plugins/api";
import { presentation } from "@/features/plugins/home-presentation";
import { fetchProjects } from "@/features/projects/api";
import { stateLabel } from "@/features/projects/model";
import { fetchSecretAssets } from "@/features/secrets/api";
import { materialLabel } from "@/features/secrets/secrets-model";
import { fetchServerAssets } from "@/features/servers/api";
import { getTunnelStatusMeta } from "@/features/tunnels/utils";
import type { OpsMessageKey } from "@/shared/i18n";
import type { IqujiIconName } from "@/shared/ui/ops-icon";
import type { HomeCard, HomeCardTarget, HomeCardVisual } from "./home-card-types";

type Translator = (key: OpsMessageKey, values?: Record<string, string | number>) => string;
type Summary = Awaited<ReturnType<typeof fetchPluginHomeCards>>["items"][number];

function recent<T extends { updatedAt?: string | null }>(items: T[]) {
  const time = (stamp?: string | null) => Date.parse(stamp ?? "") || 0;
  return [...items].sort((a, b) => time(b.updatedAt) - time(a.updatedAt)).slice(0, 5);
}

function progress(value: number, max: number, label: string): HomeCardVisual | undefined {
  return max > 0 ? { kind: "progress", value, max, label } : undefined;
}

function assetCards(
  projects: Project[],
  servers: Server[],
  secrets: SecretAsset[],
  domains: Domain[],
  t: Translator,
): HomeCard[] {
  const online = servers.filter((server) => server.status === "online").length;
  const available = secrets.filter((secret) => secret.materialStatus === "available").length;
  const latestProjects = recent(projects);
  const appCounts = latestProjects.flatMap(({ applicationIds }) =>
    applicationIds ? [applicationIds.length] : [],
  );
  const asset = (
    page: "secrets" | "projects" | "domains" | "servers",
    icon: IqujiIconName,
    total: number,
  ): HomeCard => ({
    id: `asset.${page}`,
    owner: "platform",
    title: t(`home.${page}`),
    description: t(`home.${page}Desc`),
    icon,
    defaultSize: "small",
    metric: { value: String(total), label: t("home.assetsCount") },
    status: "ready",
    target: { page },
    items: [],
  });
  return [
    {
      ...asset("secrets", "key-round", secrets.length),
      status: available < secrets.length ? "warning" : "ready",
      visual: progress(available, secrets.length, t("home.secretRatio")),
      items: recent(secrets).map((secret) => ({
        id: secret.id,
        label: secret.name,
        secondary: secret.materialStatus
          ? materialLabel(secret.materialStatus, t)
          : t("common.unknown"),
        target: { page: "secrets", search: { assetId: secret.id } },
      })),
    },
    {
      ...asset("projects", "folder", projects.length),
      visual:
        appCounts.length === latestProjects.length && appCounts.some((count) => count > 0)
          ? { kind: "bars", points: appCounts, label: t("home.projectAppCount") }
          : undefined,
      items: latestProjects.map((project) => ({
        id: project.id,
        label: project.name,
        secondary: project.applicationIds
          ? t("home.appCount", { count: project.applicationIds.length })
          : undefined,
        target: { page: "projects", search: { projectId: project.id, projectView: "overview" } },
      })),
    },
    {
      ...asset("domains", "globe", domains.length),
      items: recent(domains).map((domain) => ({
        id: domain.id,
        label: domain.name,
        target: { page: "domains", search: { domainId: domain.id } },
      })),
    },
    {
      ...asset("servers", "server", servers.length),
      metric: { value: `${online}/${servers.length}`, label: t("home.online") },
      status: online < servers.length ? "warning" : "ready",
      visual: progress(online, servers.length, t("home.serverRatio")),
      items: recent(servers).map((server) => ({
        id: server.id,
        label: server.name,
        secondary: stateLabel(server.status ?? "unknown", t),
        target: { page: "servers", search: { serverId: server.id } },
      })),
    },
  ];
}

function pluginCard(summary: Summary, t: Translator): HomeCard {
  const { pluginId, metric, visual } = summary;
  const builtin = presentation.find((entry) => entry.id === pluginId);
  const target: HomeCardTarget = summary.target ?? { page: "plugins", search: { pluginId } };
  const tunnels =
    builtin?.itemKind === "tunnel" && summary.items.some((entry) => entry.target?.search.tunnelId);
  const unit = tunnels ? "home.tunnels" : (builtin?.unit ?? "home.instances");
  return {
    ...summary,
    title: builtin ? t(builtin.title) : summary.title,
    icon: builtin?.icon ?? "boxes",
    target,
    metric: metric ? { value: metric.value, label: metric.label || t(unit) } : undefined,
    visual:
      builtin && visual?.kind === "progress" && !visual.label
        ? { ...visual, label: t("home.runningRatio") }
        : builtin?.itemKind === "release" && visual?.kind === "sparkline" && !visual.label
          ? {
              ...visual,
              label: t("home.releasesCount", {
                count: visual.points.reduce((sum, point) => sum + point, 0),
              }),
            }
          : visual,
    resources: summary.status !== "unavailable" ? summary.resources : undefined,
    items: summary.items.slice(0, 5).map((entry) => ({
      id: entry.id,
      label: entry.label,
      secondary:
        !builtin || !entry.secondary
          ? entry.secondary
          : tunnels
            ? getTunnelStatusMeta(entry.secondary, t).label
            : stateLabel(entry.secondary, t),
      target: entry.target ?? target,
    })),
  };
}

// 摘要不可用时保留运行实例对应版本的声明，避免显示未安装的插件。
async function unavailablePluginCards() {
  const { items } = await fetchPluginPackages();
  const packages = items.filter(({ manifest }) => manifest.homeCards?.length);
  const instances = packages.length ? (await fetchPluginInstances()).items : [];
  return {
    items: packages.flatMap(({ id, manifest }) =>
      (manifest.homeCards ?? [])
        .filter((card) => {
          const action = manifest.actions.find((item) => item.id === card.action && item.readOnly);
          return (
            action &&
            instances.some(
              (instance) =>
                instance.packageId === id &&
                instance.pluginId === manifest.id &&
                instance.status === "running" &&
                !instance.requiresReauthorization &&
                instance.permissions.includes(action.permission),
            )
          );
        })
        .map(
          (declaration): Summary => ({
            id: `plugin.${manifest.id}.${declaration.id}`,
            owner: "plugin",
            pluginId: manifest.id,
            title: declaration.title,
            description: declaration.description,
            defaultSize: declaration.defaultSize,
            allowedSizes: declaration.allowedSizes,
            status: "unavailable",
            items: [],
          }),
        ),
    ),
  };
}

export async function fetchAssetHomeCards(t: Translator): Promise<HomeCard[]> {
  const [projects, servers, secrets, domains] = await Promise.all([
    fetchProjects(),
    fetchServerAssets(),
    fetchSecretAssets(),
    fetchDomainAssets(),
  ]);
  return assetCards(
    projects.items ?? [],
    servers.items ?? [],
    secrets.items ?? [],
    domains.items ?? [],
    t,
  );
}

export async function fetchExtensionHomeCards(t: Translator): Promise<HomeCard[]> {
  const summaries = await fetchPluginHomeCards()
    .catch(unavailablePluginCards)
    .catch(() => ({ items: [] }));
  const cards: HomeCard[] = [];
  const plugins = new Map<string, HomeCard>();
  for (const summary of summaries.items) {
    if (!plugins.has(summary.id)) plugins.set(summary.id, pluginCard(summary, t));
  }
  for (const entry of presentation) {
    const card = plugins.get(`plugin.${entry.id}.summary`);
    if (card) {
      cards.push(card);
      plugins.delete(card.id);
    }
  }
  return cards.concat([...plugins.values()]);
}
