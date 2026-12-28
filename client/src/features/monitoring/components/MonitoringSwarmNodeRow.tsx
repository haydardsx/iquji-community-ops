import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useNavigate } from "@tanstack/react-router";
import { workspacePages } from "@/contracts/pages";
import { swarmSampleConnectionFacts } from "@/features/servers/swarm-connection";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import type { MonitoringServer } from "../api";
import type { SwarmNodeRecord, SwarmTaskRecord } from "../swarm-types";

export interface MonitoringSwarmNodeRowProps {
  node: SwarmNodeRecord;
  isWorker: boolean;
  isLastWorker: boolean;
  linkedServer?: MonitoringServer;
  nodeTasks: SwarmTaskRecord[];
}

export function MonitoringSwarmNodeRow({
  node,
  isWorker,
  isLastWorker,
  linkedServer,
  nodeTasks,
}: MonitoringSwarmNodeRowProps) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const isManager = node.role === "manager";
  const isStale = node.sampleStatus === "stale";
  const isUnverified = !isStale && node.sampleStatus !== "fresh";
  const isLeader = node.managerStatus?.toLowerCase() === "leader";
  const isReady = node.status?.toLowerCase() === "ready";
  const isDown = node.status?.toLowerCase() === "down";
  const isActive = node.availability?.toLowerCase() === "active";

  const connection = swarmSampleConnectionFacts(
    isStale || isUnverified
      ? {}
      : {
          swarmRole: node.role,
          swarmConnectionMode: node.connectionMode,
          swarmAdvertiseAddr: node.advertiseAddr,
          swarmManagerAddress: node.managerAddress,
        },
    t,
  );

  return (
    <tr
      key={node.id || node.hostname}
      className={
        isManager
          ? "ops-swarm-node-row ops-swarm-node-row--manager"
          : "ops-swarm-node-row ops-swarm-node-row--worker"
      }
    >
      <td>
        <div className="ops-node-server-cell">
          <div className="ops-node-server-title-row">
            {isWorker && !isStale && !isUnverified ? (
              <span
                className="ops-swarm-tree-connector"
                aria-hidden="true"
                title={t("monitoring.managedByManager")}
              >
                {isLastWorker ? "└─" : "├─"}
              </span>
            ) : null}
            <span className="ops-node-server-name">
              {linkedServer
                ? linkedServer.serverName
                : node.serverName || t("monitoring.externalNode")}
            </span>
            <IqujiBadge tone={linkedServer ? "info" : "neutral"}>
              {linkedServer ? t("monitoring.managedHost") : t("monitoring.externalNode")}
            </IqujiBadge>
            {linkedServer ? (
              <IqujiButton
                compact
                variant="ghost"
                type="button"
                className="ops-node-link-btn"
                onClick={() =>
                  void navigate({
                    to: workspacePages.servers.path,
                    search: { serverId: linkedServer.serverId },
                  })
                }
                title={t("monitoring.viewServerTitle")}
              >
                {t("monitoring.viewServer")}
                <OperationActivityDot scope={{ serverId: linkedServer.serverId }} />
              </IqujiButton>
            ) : null}
          </div>
          <div className="ops-node-server-sub-row">
            {linkedServer?.publicHost || node.publicHost ? (
              <span className="ops-node-server-ip">
                {t("monitoring.ip")}{" "}
                <RecordSnippet
                  inline
                  value={linkedServer?.publicHost || node.publicHost}
                  label={t("monitoring.hostAddress")}
                />
              </span>
            ) : null}
            <span className="ops-node-hostname-tag">
              {t("monitoring.hostname")}{" "}
              <RecordSnippet inline value={node.hostname} label={t("swarm.colNode")} />
            </span>
            <span className="ops-node-id-group">
              {t("monitoring.nodeId")}
              <RecordSnippet
                inline
                alwaysCopy
                value={node.id}
                label={t("monitoring.nodeIdentifier")}
                truncateLength={14}
              />
            </span>
          </div>
        </div>
      </td>
      <td>
        <div className="ops-node-role-cell">
          <IqujiBadge tone={isManager && !isStale && !isUnverified ? "info" : "neutral"}>
            {isStale || isUnverified
              ? t("swarm.statusUnverified")
              : node.role
                ? node.role.charAt(0).toUpperCase() + node.role.slice(1)
                : t("common.unknown")}
          </IqujiBadge>
          {isLeader && !isStale && !isUnverified ? (
            <span className="ops-swarm-leader-badge" title={t("swarm.leader")}>
              ⭐ Leader
            </span>
          ) : null}
        </div>
        <div
          className="ops-swarm-mono-sub"
          style={{ display: "block", overflowWrap: "anywhere", marginTop: 2 }}
          title={t("swarm.colConnection")}
        >
          {connection.label}
        </div>
      </td>
      <td>
        <div className="ops-node-status-cell">
          <IqujiBadge
            variant="dot"
            aria-hidden="true"
            tone={
              isStale
                ? "warning"
                : isUnverified
                  ? "neutral"
                  : isReady && isActive
                    ? "success"
                    : isReady || isDown
                      ? "warning"
                      : "neutral"
            }
          />
          <span className="ops-node-status-text">
            {isStale
              ? t("swarm.statusStale")
              : isUnverified
                ? t("swarm.statusUnverified")
                : isReady
                  ? t("swarm.statusReady")
                  : isDown
                    ? t("swarm.statusDown")
                    : t("common.unknown")}
            {!isStale && !isUnverified && node.availability ? ` (${node.availability})` : ""}
          </span>
        </div>
      </td>
      <td>
        <span className="ops-swarm-mono-text">
          {node.engineVersion ? "v" : null}
          <RecordSnippet
            inline
            value={node.engineVersion}
            truncateLength={12}
            label={t("swarm.colEngine")}
          />
        </span>
      </td>
      <td>
        <div className="ops-node-tasks-cell">
          {nodeTasks.length === 0 ? (
            <span className="ops-muted-hint">{t("monitoring.noTasks")}</span>
          ) : (
            <div className="ops-node-tasks-flow">
              {nodeTasks.map((task) => {
                const isRunning = task.currentState?.toLowerCase() === "running";
                return (
                  <span
                    key={task.id}
                    className="ops-node-task-chip"
                    data-tone={isRunning ? "success" : "warning"}
                  >
                    <IqujiBadge
                      variant="dot"
                      aria-hidden="true"
                      tone={isRunning ? "success" : "warning"}
                    />
                    {task.serviceName && (
                      <RecordSnippet
                        inline
                        className="ops-node-task-chip__name"
                        value={task.serviceName}
                        label={t("projects.serviceName")}
                      />
                    )}
                    {task.id && (
                      <RecordSnippet
                        inline
                        value={task.id}
                        label={t("swarm.colTaskId")}
                        truncateLength={10}
                      />
                    )}
                    <span className="ops-node-task-chip__state">
                      {task.currentState || "unknown"}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </td>
    </tr>
  );
}
