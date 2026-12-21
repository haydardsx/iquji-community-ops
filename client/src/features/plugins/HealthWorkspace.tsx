import { IqujiBadge, IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  fetchMonitoringAgents,
  fetchMonitoringServers,
  MONITORING_REFRESH_MS,
} from "@/features/monitoring/api";
import {
  agentStatusLabel,
  formatBytes,
  formatPercent,
  formatSampleTime,
} from "@/features/monitoring/monitoring-utils";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import "./plugin-runtime.css";
import "./monitoring-workspace.css";

/** 主机监控直接读取独立 Agent，不查询网关或推断应用后端健康。 */
export function HealthWorkspace({ serverId }: { serverId?: string }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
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
  const server = servers.data?.items.find((item) => item.id === serverId);
  const agent = agents.data?.items.find((item) => item.serverId === serverId);
  const sample = samples.data?.items.find((item) => item.serverId === serverId);
  const status = agent?.status ?? "not_installed";
  const installed = agent && !["not_installed", "uninstalled"].includes(status);
  const fresh = sample?.sampleStatus === "fresh" && status === "online";
  const failure = servers.error ?? agents.error ?? samples.error;
  const bytes = (value?: number) => (value === 0 ? "0 B" : formatBytes(value));
  const metrics = [
    { label: "CPU", value: sample?.cpuPercent },
    { label: t("monitoring.memoryLabel"), value: sample?.memoryPercent },
    { label: t("monitoring.diskLabel"), value: sample?.diskPercent },
  ];
  const network = [
    [t("healthWorkspace.networkReceived"), fresh ? bytes(sample?.networkReceivedBytes) : "—"],
    [t("healthWorkspace.networkSent"), fresh ? bytes(sample?.networkSentBytes) : "—"],
  ];
  const manage = () =>
    void navigate({
      to: "/plugins",
      search: { pluginId: "iquops-health", tab: "monitoring", serverId, drawer: "install" },
    });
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
      <header className="ops-plugin-records-header">
        <div className="ops-plugin-records-heading">
          <h1>{server?.name ?? serverId}</h1>
          {agent ? (
            <IqujiBadge
              tone={
                status === "online"
                  ? "success"
                  : ["offline", "stale"].includes(status)
                    ? "warning"
                    : "neutral"
              }
            >
              {agentStatusLabel(status, t)}
            </IqujiBadge>
          ) : null}
        </div>
        <IqujiIconButton
          compact
          variant="ghost"
          icon={<IqujiIcon decorative name="refresh" size={16} />}
          label={t("common.refresh")}
          disabled={agents.isFetching || samples.isFetching}
          data-ops-guide-action="plugin.monitoring-refresh"
          onClick={() => void Promise.all([agents.refetch(), samples.refetch()])}
        />
      </header>
      {failure ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(failure, t)}
        />
      ) : null}
      {agents.isPending || samples.isPending ? (
        <SectionSkeleton label={t("common.loading")} rows={3} columns={3} />
      ) : installed ? (
        <>
          <div className="ops-monitoring-overview">
            <section className="ops-monitoring-section">
              <h2>{t("healthWorkspace.resources")}</h2>
              <dl className="ops-monitoring-resources">
                {metrics.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <span className="ops-monitoring-meter" aria-hidden="true">
                        <span
                          style={{
                            width: `${fresh ? Math.min(Math.max(value ?? 0, 0), 100) : 0}%`,
                          }}
                          data-warning={(fresh && value !== undefined && value >= 85) || undefined}
                        />
                      </span>
                      <strong>{fresh ? formatPercent(value) : "—"}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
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
          {agent.lastError ? (
            <RequestErrorNotice
              title={t("healthWorkspace.monitoringUnavailable")}
              message={agent.lastError}
            />
          ) : null}
          <details className="ops-plugin-records-help">
            <summary>{t("healthWorkspace.monitoringHelp")}</summary>
            <p>{t("pluginRuntime.monitoringHint")}</p>
            <dl className="ops-plugin-facts">
              <dt>{t("pluginRuntime.version")}</dt>
              <dd>{agent.version || "—"}</dd>
              <dt>{t("pluginRuntime.heartbeat")}</dt>
              <dd>{formatSampleTime(agent.lastHeartbeatAt, locale)}</dd>
            </dl>
          </details>
        </>
      ) : !failure ? (
        <PluginWorkspaceEmpty
          icon="activity"
          title={t("healthWorkspace.noMonitor")}
          body={t("healthWorkspace.noMonitorBody")}
          action={
            <IqujiButton compact variant="secondary" onClick={manage}>
              {t("pluginInfrastructure.title")}
            </IqujiButton>
          }
        />
      ) : null}
    </section>
  );
}
