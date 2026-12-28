import { IqujiEmptyState, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";

import type { PluginInstance } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { fetchServerHealth, fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances } from "./api";
import { GatewayConsumerRoutes } from "./GatewayConsumerRoutes";
import { GatewayDomains } from "./GatewayDomains";
import { GatewayRoutes } from "./GatewayRoutes";
import { ServerInstanceCard } from "./ServerInstanceCard";
import "./tinyslb-workspace.css";

type PrefillUpstream = {
  id?: string;
  name: string;
  protocol: "http" | "https";
  address: string;
  port: number;
  weight?: number;
};

export type GatewayPrefill = {
  applicationId: string;
  applicationName: string;
  name?: string;
  upstreams: PrefillUpstream[];
};

export function parseGatewayPrefill(value?: string): GatewayPrefill | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const item = parsed as Record<string, unknown>;
    if (typeof item.applicationId !== "string" || typeof item.applicationName !== "string")
      return undefined;
    if (!Array.isArray(item.upstreams)) return undefined;
    if (
      !item.applicationId.trim() ||
      !item.upstreams.length ||
      item.upstreams.length > 100 ||
      !item.upstreams.every(isPrefillUpstream)
    )
      return undefined;
    const upstreams = item.upstreams;
    return {
      applicationId: item.applicationId,
      applicationName: item.applicationName,
      ...(typeof item.name === "string" ? { name: item.name } : {}),
      upstreams,
    };
  } catch {
    return undefined;
  }
}

function isPrefillUpstream(value: unknown): value is PrefillUpstream {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.name === "string" &&
    typeof item.address === "string" &&
    item.address.trim().length > 0 &&
    typeof item.port === "number" &&
    Number.isInteger(item.port) &&
    item.port >= 1 &&
    item.port <= 65535 &&
    (item.id === undefined || typeof item.id === "string") &&
    (item.weight === undefined ||
      (typeof item.weight === "number" &&
        Number.isInteger(item.weight) &&
        item.weight > 0 &&
        item.weight <= 1000)) &&
    (item.protocol === "http" || item.protocol === "https")
  );
}

function instanceStatus(instance?: PluginInstance) {
  if (!instance) return "missing";
  if (
    instance.status === "running" &&
    (instance.requiresReauthorization || instance.health?.status !== "healthy")
  )
    return "unverified";
  return instance.status;
}

/** 网关工作区展示已关联域名，管理本机的应用转发规则。 */
export function TinySLBWorkspace({
  serverId,
  gatewayPrefill,
}: {
  serverId?: string;
  gatewayPrefill?: string;
}) {
  const { t } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: ["plugins", "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const current = servers.data?.items.find((server) => server.id === serverId);
  const instance = (instances.data?.items ?? []).find(
    (item) => item.pluginId === "iquops-tinyslb" && item.serverId === current?.id,
  );
  const health = useQuery({
    queryKey: ["server-health", current?.id],
    queryFn: () => fetchServerHealth(current?.id ?? ""),
    enabled: Boolean(current),
    refetchInterval: 15000,
  });
  const metrics = (health.data?.serverHealth?.metrics ??
    current?.health?.metrics ??
    {}) as ServerRuntimeMetrics;
  const status = instanceStatus(instance);
  const prefill = parseGatewayPrefill(gatewayPrefill);
  if (servers.isPending || instances.isPending)
    return <IqujiLoadingState label={t("common.loading")} />;
  if (servers.error || instances.error)
    return (
      <RequestErrorNotice
        title={t("slb.loadFailed")}
        message={errorMessage(servers.error ?? instances.error, t)}
      />
    );
  if (!current)
    return (
      <IqujiEmptyState
        title={t(serverId ? "pluginRuntime.serverMissing" : "servers.emptySelectionTitle")}
        body={t(prefill ? "gatewayWorkspace.selectGateway" : "pluginRuntime.chooseServer")}
      />
    );

  return (
    <div className="ops-slb-workspace" data-ops-guide-server={current.id}>
      <ServerInstanceCard
        kind="gateway"
        server={current}
        instance={instance}
        docker={metrics.docker === true ? true : metrics.docker === false ? false : undefined}
      >
        {status === "running" ? (
          <GatewayDomains key={`${current.id}-domains`} server={current} />
        ) : null}
      </ServerInstanceCard>
      {status === "unverified" && (
        <p className="ops-muted">{t("gatewayWorkspace.waitingForHealth")}</p>
      )}
      {status === "running" ? (
        <>
          <GatewayRoutes key={`${current.id}-routes`} server={current} prefill={prefill} />
          <GatewayConsumerRoutes serverId={current.id} />
        </>
      ) : null}
    </div>
  );
}
