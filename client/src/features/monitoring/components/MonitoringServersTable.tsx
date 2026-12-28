import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { workspacePages } from "@/contracts/pages";
import { getSwarmConnectionFacts } from "@/features/servers/swarm-connection";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import type { MonitoringServer } from "../api";
import { agentStatusLabel, formatSampleTime, formatTimeAgo } from "../monitoring-utils";
import { ResourceUsage } from "./ResourceUsage";

export function MonitoringServersTable({
  isLoading,
  items,
  onlyAbnormal,
  searchKeyword,
}: {
  items: MonitoringServer[];
  isLoading: boolean;
  searchKeyword: string;
  onlyAbnormal: boolean;
}) {
  const navigate = useNavigate();
  const { t, locale } = useI18n();

  const filteredData = useMemo(() => {
    return items.filter((item) => {
      if (onlyAbnormal) {
        const isOffline =
          item.connectionStatus === "offline" || ["offline", "stale"].includes(item.agentStatus);
        const hasAlerts = (item.alerts && item.alerts.length > 0) || item.sampleStatus === "stale";
        if (!isOffline && !hasAlerts) return false;
      }
      if (searchKeyword.trim()) {
        const kw = searchKeyword.trim().toLowerCase();
        const nMatch = item.serverName?.toLowerCase().includes(kw);
        const hMatch = item.publicHost?.toLowerCase().includes(kw);
        const sMatch = item.serverId?.toLowerCase().includes(kw);
        return nMatch || hMatch || sMatch;
      }
      return true;
    });
  }, [items, onlyAbnormal, searchKeyword]);

  const columns = useMemo<IqujiDataTableColumn<MonitoringServer>[]>(
    () => [
      {
        accessorKey: "serverName",
        header: t("monitoring.colServerHost"),
        cell: ({ row }) => {
          const publicHost = row.original.publicHost;
          const swarmConnection = getSwarmConnectionFacts(row.original, t);
          return (
            <div className="ops-primary-title-cell">
              <IqujiButton
                variant="ghost"
                type="button"
                className="ops-table-link-btn"
                onClick={() =>
                  navigate({
                    to: workspacePages.servers.path,
                    search: { serverId: row.original.serverId },
                  })
                }
              >
                {row.original.serverName}
                <OperationActivityDot scope={{ serverId: row.original.serverId }} />
              </IqujiButton>
              {publicHost ? (
                <RecordSnippet
                  inline
                  alwaysCopy
                  className="ops-primary-title-cell__sub"
                  value={publicHost}
                  label={t("monitoring.hostAddress")}
                />
              ) : (
                <span className="ops-primary-title-cell__sub">
                  {t("monitoring.unconfiguredExtAddress")}
                </span>
              )}
              {row.original.swarmRole === "manager" || row.original.swarmRole === "worker" ? (
                <span className="ops-primary-title-cell__sub">Swarm {swarmConnection.label}</span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "resources",
        header: t("monitoring.colResourceWatermark"),
        cell: ({ row }) => {
          const cpu = row.original.cpuPercent;
          const mem = row.original.memoryPercent;
          const disk = row.original.diskPercent;

          if (row.original.sampleStatus !== "fresh") {
            return (
              <span
                style={{
                  color: "var(--iquji-color-muted)",
                  fontSize: "var(--iquji-font-size-caption)",
                }}
              >
                {row.original.sampleStatus === "stale"
                  ? t("monitoring.resourceSampleStale")
                  : t("monitoring.resourceNotSampled")}
              </span>
            );
          }

          return (
            <div className="ops-watermark-row">
              <ResourceUsage label="CPU" value={cpu} />
              <ResourceUsage label={t("monitoring.memoryLabel")} value={mem} />
              <ResourceUsage label={t("monitoring.diskLabel")} value={disk} />
            </div>
          );
        },
      },
      {
        id: "agent",
        header: t("monitoring.colAgentStatus"),
        cell: ({ row }) => {
          const isOnline = row.original.agentStatus === "online";
          const tone = isOnline
            ? "success"
            : ["offline", "stale"].includes(row.original.agentStatus)
              ? "warning"
              : "neutral";
          const version = row.original.agentVersion;
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <IqujiBadge variant="dot" aria-hidden="true" tone={tone} />
                <IqujiBadge tone={tone}>{agentStatusLabel(row.original.agentStatus, t)}</IqujiBadge>
              </div>
              {version ? (
                <RecordSnippet
                  inline
                  value={version}
                  truncateLength={16}
                  className="ops-muted"
                  label={t("pluginRuntime.version")}
                />
              ) : null}
            </div>
          );
        },
      },
      {
        id: "heartbeat",
        header: t("monitoring.colLastHeartbeat"),
        cell: ({ row }) => {
          const time = row.original.lastHeartbeatAt;
          const sampledAt = row.original.lastSampleAt;
          return (
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "var(--iquji-font-size-body-sm)",
                  color: "var(--iquji-color-text)",
                }}
              >
                {t("monitoring.heartbeatPrefix", { time: formatTimeAgo(time, t) })}
              </span>
              {time ? (
                <span
                  style={{
                    fontSize: "var(--iquji-font-size-micro)",
                    color: "var(--iquji-color-muted)",
                    fontFamily: "var(--iquji-font-mono)",
                  }}
                >
                  {formatSampleTime(time, locale)}
                </span>
              ) : null}
              <span className="ops-primary-title-cell__sub">
                {t("monitoring.samplePrefix", { time: formatSampleTime(sampledAt, locale) })}
              </span>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: t("common.actions"),
        cell: ({ row }) => {
          return (
            <IqujiButton
              compact
              iconEnd={<IqujiIcon decorative name="arrow-right" size={13} />}
              onClick={() =>
                navigate({
                  to: workspacePages.servers.path,
                  search: { serverId: row.original.serverId },
                })
              }
              variant="ghost"
            >
              {t("monitoring.manageServer")}
            </IqujiButton>
          );
        },
      },
    ],
    [navigate, locale, t],
  );

  if (isLoading) {
    return <IqujiLoadingState label={t("monitoring.loadingServers")} />;
  }

  if (filteredData.length === 0) {
    return (
      <div style={{ padding: 24 }}>
        <IqujiEmptyState
          body={
            searchKeyword || onlyAbnormal
              ? t("monitoring.noMatchingHostsBody")
              : t("monitoring.noServersBody")
          }
          icon={<IqujiIcon decorative name="server" />}
          title={
            searchKeyword || onlyAbnormal
              ? t("monitoring.noMatchingHostsTitle")
              : t("monitoring.noServersTitle")
          }
        />
      </div>
    );
  }

  return (
    <div className="ops-servers-view-container">
      <IqujiDataTable
        columns={columns}
        data={filteredData}
        label={t("monitoring.serversTableAria")}
        rowKey={(row) => row.serverId}
      />
    </div>
  );
}
