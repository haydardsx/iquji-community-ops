import {
  IqujiAsyncStateFrame,
  IqujiBadge,
  IqujiDiagnosticBanner,
  IqujiEmptyState,
} from "@iquji-community/web-component";
import { type ReactNode, useMemo, useState } from "react";
import type { ApplicationRuntime, DeploymentService, Server } from "@/contracts/types";
import { errorMessage, operationErrorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { TerminalDrawer } from "@/shared/ui/terminal-drawer";
import { ApplicationRuntimeActions } from "./ApplicationRuntimeActions";
import { stateLabel, stateTone } from "./model";
import "./ApplicationRuntimeSection.css";

type RuntimeRow = {
  slotKey: string;
  serviceName: string;
  serverId?: string;
  configuredReplicas?: number;
  live?: ApplicationRuntime["services"][number];
};

const noop = () => {};

function computeServiceStatus(
  service: ApplicationRuntime["services"][0],
  t: (key: string) => string,
): {
  label: string;
  tone: "success" | "warning" | "danger" | "neutral" | "info";
} {
  if (service.desiredReplicas === 0) {
    return { label: t("state.stopped") || "已停止", tone: "neutral" };
  }
  if (service.runningReplicas >= service.desiredReplicas) {
    return { label: t("state.running") || "运行中", tone: "success" };
  }
  if (service.runningReplicas > 0) {
    return { label: t("state.degraded") || "部分就绪", tone: "warning" };
  }
  if (service.tasks.some((item) => item.status === "failed" || item.status === "rejected")) {
    return { label: t("state.failed") || "执行失败", tone: "danger" };
  }
  return { label: t("state.starting") || "启动中", tone: "info" };
}

function ServiceCard({
  row,
  selected,
  serverName,
  servers,
  unavailable,
  applicationId,
  dirty,
  onChanged,
}: {
  row: RuntimeRow;
  selected: boolean;
  serverName?: string;
  servers: Server[];
  unavailable: boolean;
  applicationId?: string;
  dirty: boolean;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [terminalOpen, setTerminalOpen] = useState(false);
  const { live } = row;
  const serviceRuntime: ApplicationRuntime | undefined = live
    ? { availability: "available", status: "running", checkedAt: "", services: [live] }
    : undefined;
  const status = live
    ? computeServiceStatus(live, t)
    : {
        label: t(unavailable ? "state.unknown" : "state.not_deployed"),
        tone: "neutral" as const,
      };
  const abnormalTasks = live?.tasks.filter(
    (task) =>
      Boolean(task.error) ||
      task.status === "failed" ||
      task.status === "rejected" ||
      (live.runningReplicas < live.desiredReplicas && task.status !== "running"),
  );
  const ports = live?.ports ?? [];
  const replicas = live
    ? `${live.runningReplicas}/${live.desiredReplicas}`
    : String(row.configuredReplicas ?? 1);
  return (
    <>
      <article
        className="ops-runtime-service"
        aria-label={row.serviceName}
        data-ops-selected-service={selected || undefined}
      >
        <div className="ops-runtime-service__head">
          <RecordSnippet
            inline
            alwaysCopy
            className="ops-runtime-service__name"
            value={row.serviceName}
            label={t("projects.serviceName")}
            truncateLength={14}
          />
          <div className="ops-runtime-service__head-actions">
            <IqujiBadge className="ops-deployment-status" tone={status.tone}>
              {status.label}
            </IqujiBadge>
            {live && applicationId ? (
              <ApplicationRuntimeActions
                applicationId={applicationId}
                runtime={serviceRuntime}
                dirty={dirty}
                serviceSlotKey={row.slotKey}
                onChanged={onChanged}
                onTerminal={() => setTerminalOpen(true)}
              />
            ) : null}
          </div>
        </div>
        <div className="ops-runtime-service__meta" data-multiple={ports.length > 1 || undefined}>
          {row.serverId && !serverName ? (
            <RecordSnippet
              inline
              alwaysCopy
              value={row.serverId}
              label={t("servers.title")}
              truncateLength={16}
            />
          ) : (
            <span className="ops-runtime-service__server" title={serverName}>
              {serverName || t("projects.serviceNotSelected")}
            </span>
          )}
          <span
            className="ops-runtime-replicas-count"
            title={
              live
                ? t("projects.serviceReplicasCol")
                : t("deploymentConfig.countReplicas", { count: replicas })
            }
          >
            {replicas}
          </span>
          {ports.length ? (
            <ul className="ops-runtime-ports-wrap">
              {ports.map((port) => {
                const published = port.publishedPort
                  ? `${t("slb.publishedPort")} ${port.publishedPort}`
                  : t("projects.runtimePortInternal");
                const detail = `${port.name} · ${port.protocol.toUpperCase()} ${port.containerPort} · ${published}`;
                return (
                  <li
                    key={`${port.name}:${port.protocol}:${port.containerPort}`}
                    title={detail}
                    aria-label={detail}
                  >
                    {port.name} · {port.containerPort}
                  </li>
                );
              })}
            </ul>
          ) : (
            <span>—</span>
          )}
        </div>
        {abnormalTasks?.length ? (
          <div className="ops-runtime-tasks">
            {abnormalTasks.map((task) => (
              <span key={task.id} className="ops-runtime-task-pill">
                <span className="ops-runtime-task-dot" data-tone={stateTone(task.status)} />
                <span>{stateLabel(task.status, t)}</span>
                {task.error ? <span className="ops-runtime-task-err"> · {task.error}</span> : null}
              </span>
            ))}
          </div>
        ) : null}
      </article>
      {applicationId && (
        <TerminalDrawer
          open={terminalOpen}
          onOpenChange={setTerminalOpen}
          kind="application"
          id={applicationId}
          name={row.serviceName}
          runtime={serviceRuntime}
          servers={servers}
        />
      )}
    </>
  );
}

export function ApplicationRuntimeSection({
  children,
  selectedServiceSlotKey,
  runtime,
  servers = [],
  configuredServices = [],
  loading,
  error,
  dirty,
  applicationId,
  onChanged = noop,
}: {
  children?: ReactNode;
  selectedServiceSlotKey?: string;
  runtime?: ApplicationRuntime;
  servers?: Server[];
  configuredServices?: (DeploymentService & { replicas?: number })[];
  loading: boolean;
  error: unknown;
  dirty: boolean;
  applicationId?: string;
  onChanged?: () => void;
}) {
  const { t } = useI18n();
  const available = runtime?.availability === "available";

  const rows: RuntimeRow[] = useMemo(() => {
    const liveList = available ? (runtime?.services ?? []) : [];
    const bySlot = new Map(liveList.map((item) => [item.serviceSlotKey, item]));
    const merged: RuntimeRow[] = configuredServices.map((item) => {
      const live = bySlot.get(item.slotKey);
      bySlot.delete(item.slotKey);
      return {
        slotKey: item.slotKey,
        serviceName: live?.serviceName ?? item.serviceName,
        serverId: live?.serverId || item.serverId,
        configuredReplicas: item.replicas ?? 1,
        live,
      };
    });
    for (const extra of bySlot.values()) {
      merged.push({
        slotKey: extra.serviceSlotKey,
        serviceName: extra.serviceName,
        serverId: extra.serverId,
        live: extra,
      });
    }
    if (selectedServiceSlotKey) {
      merged.sort(
        (a, b) =>
          Number(b.slotKey === selectedServiceSlotKey) -
          Number(a.slotKey === selectedServiceSlotKey),
      );
    }
    return merged;
  }, [available, configuredServices, runtime?.services, selectedServiceSlotKey]);

  return (
    <section
      className="ops-runtime-overview"
      aria-label={t("projects.actualRuntimeState")}
      data-ops-guide-action={children ? "application_generations" : undefined}
    >
      {children}
      {loading && !runtime ? (
        <SectionSkeleton label={t("projects.checkingRemoteSwarm")} columns={4} />
      ) : null}
      {error ? (
        <IqujiDiagnosticBanner
          title={t("projects.readRuntimeStateFailed")}
          description={errorMessage(error, t)}
          tone="danger"
        />
      ) : null}
      {runtime && !available ? (
        <IqujiDiagnosticBanner
          compact
          title={
            runtime.availability === "not_deployed"
              ? t("projects.serviceNotDeployed")
              : t("projects.runtimeUnavailable")
          }
          description={
            runtime.unavailableReason
              ? operationErrorMessage(runtime.unavailableReason, undefined, t)
              : t("projects.checkConfigPrompt")
          }
          tone="info"
        />
      ) : null}
      {available && dirty ? (
        <IqujiDiagnosticBanner compact tone="warning" title={t("projects.saveFirstRunOpPrompt")} />
      ) : null}

      {runtime && (rows.length > 0 || available) ? (
        <IqujiAsyncStateFrame
          state={loading ? "refreshing" : "ready"}
          refreshLabel={t("projects.checkingRemoteSwarm")}
        >
          {rows.length ? (
            <section className="ops-runtime-services" aria-label={t("projects.serviceTableLabel")}>
              {rows.map((row) => (
                <ServiceCard
                  key={row.slotKey}
                  row={row}
                  selected={row.slotKey === selectedServiceSlotKey}
                  serverName={servers.find((server) => server.id === row.serverId)?.name}
                  servers={servers}
                  unavailable={runtime.availability === "unavailable"}
                  applicationId={applicationId}
                  dirty={dirty}
                  onChanged={onChanged}
                />
              ))}
            </section>
          ) : (
            <IqujiEmptyState
              title={t("projects.emptyServices")}
              body={t("projects.emptyServicesDesc")}
            />
          )}
        </IqujiAsyncStateFrame>
      ) : null}
    </section>
  );
}
