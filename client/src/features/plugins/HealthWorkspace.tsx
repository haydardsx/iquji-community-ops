import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import {
  fetchMonitoringAgents,
  fetchMonitoringServers,
  MONITORING_REFRESH_MS,
} from "@/features/monitoring/api";
import { ResourceUsage } from "@/features/monitoring/components/ResourceUsage";
import {
  agentStatusLabel,
  formatBytes,
  formatSampleTime,
} from "@/features/monitoring/monitoring-utils";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import {
  needsPluginAuthorization,
  pluginInstancePresentation,
} from "./plugin-instance-presentation";
import { ServerInstanceCard } from "./ServerInstanceCard";
import "./plugin-runtime.css";
import "./monitoring-workspace.css";

/** 主机监控直接读取独立 Agent，不查询网关或推断应用后端健康。 */
export function HealthWorkspace({ serverId }: { serverId?: string }) {
  const { t, locale } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const agents = useQuery({
    queryKey: ["monitoring-agents"],
    queryFn: fetchMonitoringAgents,
    enabled: Boolean(serverId),
    refetchInterval: MONITORING_REFRESH_MS,
  });
  const samples = useQuery({
    queryKey: ["monitoring-servers"],
    queryFn: fetchMonitoringServers,
    enabled: Boolean(serverId),
    refetchInterval: MONITORING_REFRESH_MS,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const server = servers.data?.items.find((item) => item.id === serverId);
  const instance = instances.data?.items.find(
    (item) => item.serverId === serverId && item.pluginId === "iquops-health",
  );
  const agent = agents.data?.items.find((item) => item.serverId === serverId);
  const sample = samples.data?.items.find((item) => item.serverId === serverId);
  const status = agent?.status ?? "not_installed";
  const installedAgent =
    agent && !["not_installed", "uninstalled"].includes(status) ? agent : undefined;
  const installed = Boolean(installedAgent);
  const fresh = sample?.sampleStatus === "fresh" && status === "online";
  const metrics = [
    { label: "CPU", value: sample?.cpuPercent },
    { label: t("monitoring.memoryLabel"), value: sample?.memoryPercent },
    { label: t("monitoring.diskLabel"), value: sample?.diskPercent },
  ];
  const network = [
    [t("healthWorkspace.networkReceived"), fresh ? formatBytes(sample?.networkReceivedBytes) : "—"],
    [t("healthWorkspace.networkSent"), fresh ? formatBytes(sample?.networkSentBytes) : "—"],
  ];
  const failure = servers.error ?? agents.error ?? samples.error ?? instances.error;
  const badge: { tone: "success" | "warning" | "neutral" | "danger"; label: string } = installed
    ? {
        tone: status === "online" ? "success" : "warning",
        label: agentStatusLabel(status, t),
      }
    : instance && (needsPluginAuthorization(instance) || instance.status !== "running")
      ? (() => {
          const presentation = pluginInstancePresentation(
            instance,
            server?.health?.metrics as ServerRuntimeMetrics | undefined,
          );
          return { ...presentation, label: t(presentation.label) };
        })()
      : {
          tone: "neutral",
          label: agentStatusLabel("not_installed", t),
        };

  if (!serverId || (servers.isSuccess && !server))
    return (
      <PluginWorkspaceEmpty
        icon="server"
        title={t(serverId ? "pluginRuntime.serverMissing" : "healthWorkspace.selectServer")}
        body={t("healthWorkspace.selectServerBody")}
      />
    );

  return (
    <section className="ops-plugin-records">
      {server ? (
        <ServerInstanceCard
          kind="health"
          server={server}
          instance={instance}
          loading={!instances.isSuccess || agents.isPending}
          heading={
            <div className="ops-server-instance__name">
              <OpsIcon decorative name="activity" size={19} />
              <h2>{server.name}</h2>
              <IqujiBadge tone={badge.tone}>{badge.label}</IqujiBadge>
            </div>
          }
          headerActions={
            <IqujiButton
              compact
              variant="ghost"
              iconStart={<OpsIcon decorative name="refresh" size={16} />}
              disabled={agents.isFetching || samples.isFetching}
              data-ops-guide-action="plugin.monitoring-refresh"
              onClick={() => void Promise.all([agents.refetch(), samples.refetch()])}
            >
              {t("common.refresh")}
            </IqujiButton>
          }
        >
          {installedAgent ? (
            <dl className="ops-monitoring-instance__facts">
              <div>
                <dt>{t("pluginRuntime.publicHost")}</dt>
                <dd>{server.publicHost || "—"}</dd>
              </div>
              <div>
                <dt>{t("pluginRuntime.version")}</dt>
                <dd>{installedAgent.version || "—"}</dd>
              </div>
              <div>
                <dt>{t("pluginRuntime.heartbeat")}</dt>
                <dd>{formatSampleTime(installedAgent.lastHeartbeatAt, locale)}</dd>
              </div>
            </dl>
          ) : null}
        </ServerInstanceCard>
      ) : null}

      {failure ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(failure, t)}
        />
      ) : null}
      {agents.isPending || samples.isPending ? (
        <SectionSkeleton label={t("common.loading")} rows={3} columns={3} />
      ) : installedAgent ? (
        <>
          <div className="ops-monitoring-overview">
            <section className="ops-monitoring-section">
              <h2>{t("healthWorkspace.resources")}</h2>
              <div className="ops-monitoring-resources">
                {metrics.map(({ label, value }) => (
                  <ResourceUsage key={label} label={label} value={fresh ? value : undefined} />
                ))}
              </div>
            </section>
            <section className="ops-monitoring-section ops-monitoring-section--network">
              <h2>{t("healthWorkspace.network")}</h2>
              <dl className="ops-monitoring-network">
                {network.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
          <div className="ops-monitoring-sample">
            <span>
              {t("monitoring.samplePrefix", {
                time: formatSampleTime(sample?.lastSampleAt, locale),
              })}
            </span>
            {!fresh ? (
              <span>
                {t(
                  sample?.sampleStatus === "stale"
                    ? "monitoring.resourceSampleStale"
                    : "monitoring.resourceNotSampled",
                )}
              </span>
            ) : null}
          </div>
          {installedAgent.lastError ? (
            <RequestErrorNotice
              title={t("healthWorkspace.monitoringUnavailable")}
              message={installedAgent.lastError}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
