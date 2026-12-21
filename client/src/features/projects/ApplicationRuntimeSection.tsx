import {
  IqujiAsyncStateFrame,
  IqujiBadge,
  IqujiButton,
  IqujiDiagnosticBanner,
  IqujiDropdownMenu,
  IqujiTag,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMemo, useState } from "react";
import type { ApplicationRuntime, Server, SwarmServiceConfig } from "@/contracts/types";
import { errorMessage, operationErrorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FieldHelp } from "@/shared/ui/field-help";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { runApplicationAction } from "./api";
import { stateLabel, stateTone } from "./model";
import "./ApplicationRuntimeSection.css";

type Action = "start" | "stop" | "restart" | "uninstall";

type RuntimeRow = {
  slotKey: string;
  serviceName: string;
  serverId?: string;
  configuredReplicas?: number;
  live?: ApplicationRuntime["services"][number];
};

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

export function ApplicationRuntimeSection({
  applicationId,
  selectedServiceSlotKey,
  runtime,
  servers = [],
  configuredServices = [],
  loading,
  error,
  onChanged,
  dirty,
  hasActiveRoutes,
}: {
  applicationId: string;
  selectedServiceSlotKey?: string;
  runtime?: ApplicationRuntime;
  servers?: Server[];
  configuredServices?: SwarmServiceConfig[];
  loading: boolean;
  error: unknown;
  onChanged: () => void;
  dirty: boolean;
  hasActiveRoutes: boolean;
}) {
  const { t, locale } = useI18n();
  const [action, setAction] = useState<Action | null>(null);
  const [retryAction, setRetryAction] = useState<Action | null>(null);
  const operation = useConfirmedOperation();
  const available = runtime?.availability === "available";
  const hasStopped = runtime?.services.some((service) => service.desiredReplicas === 0);
  const hasRunning = runtime?.services.some((service) => service.desiredReplicas > 0);

  const labels: Record<Action, string> = useMemo(
    () => ({
      start: t("projects.actionStart"),
      stop: t("projects.actionStop"),
      restart: t("projects.actionRestart"),
      uninstall: t("projects.actionUninstall"),
    }),
    [t],
  );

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
    return merged;
  }, [available, configuredServices, runtime?.services]);

  const choose = (name: Action) => {
    operation.reset();
    setRetryAction(name);
    setAction(name);
  };
  const submit = async () => {
    if (!action) return;
    try {
      await operation.submit({
        action: action === "uninstall" ? "uninstall_application" : `${action}_application`,
        targetKind: "application",
        targetId: applicationId,
        label: labels[action],
        create: (requestKey) => runApplicationAction(applicationId, action, requestKey),
      });
      setAction(null);
      onChanged();
    } catch {
      /* 由统一操作反馈保留重试入口。 */
    }
  };

  const columns: IqujiDataTableColumn<RuntimeRow>[] = [
    {
      id: "service",
      header: t("projects.serviceRuntimeCol"),
      cell: ({ row: { original } }) => (
        <div
          className="ops-table-cell-stack"
          data-ops-selected-service={original.slotKey === selectedServiceSlotKey || undefined}
        >
          <span className="ops-table-primary-cell">{original.slotKey}</span>
          <RecordSnippet
            value={original.serviceName}
            label={original.serviceName}
            truncateLength={14}
          />
        </div>
      ),
    },
    {
      id: "server",
      header: t("servers.title"),
      cell: ({ row: { original } }) => {
        if (!original.serverId) {
          return <span className="ops-muted">{t("projects.serviceNotSelected")}</span>;
        }
        return servers.find((s) => s.id === original.serverId)?.name || original.serverId;
      },
    },
    {
      id: "status",
      header: t("projects.serviceStatusCol"),
      cell: ({ row: { original } }) => {
        if (!original.live) {
          return (
            <div className="ops-runtime-status-cell">
              <IqujiBadge tone="neutral">
                {t(
                  runtime?.availability === "unavailable" ? "state.unknown" : "state.not_deployed",
                )}
              </IqujiBadge>
              <span className="ops-muted ops-runtime-replicas-count">
                {original.configuredReplicas ?? 1}
              </span>
            </div>
          );
        }
        const status = computeServiceStatus(original.live, t);
        return (
          <div className="ops-runtime-status-cell">
            <IqujiBadge tone={status.tone}>{status.label}</IqujiBadge>
            <span className="ops-runtime-replicas-count">
              <strong>{original.live.runningReplicas}</strong>
              <span className="ops-muted"> / </span>
              <span>{original.live.desiredReplicas}</span>
            </span>
          </div>
        );
      },
    },
    {
      id: "tasksAndPorts",
      header: t("projects.serviceTasksCol"),
      cell: ({ row: { original } }) => {
        const live = original.live;
        if (!live) return <span className="ops-muted">—</span>;
        const abnormalTasks = live.tasks.filter(
          (task) =>
            Boolean(task.error) ||
            task.status === "failed" ||
            task.status === "rejected" ||
            (live.runningReplicas < live.desiredReplicas && task.status !== "running"),
        );
        const ports = live.ports ?? [];
        if (!abnormalTasks.length && !ports.length) {
          return <span className="ops-muted">—</span>;
        }
        return (
          <div className="ops-runtime-table-meta">
            {abnormalTasks.length ? (
              <div className="ops-runtime-tasks">
                {abnormalTasks.map((task) => (
                  <span key={task.id} className="ops-runtime-task-pill">
                    <span className="ops-runtime-task-dot" data-tone={stateTone(task.status)} />
                    <span>{stateLabel(task.status, t)}</span>
                    {task.error ? (
                      <span className="ops-runtime-task-err"> · {task.error}</span>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
            {ports.length ? (
              <div className="ops-runtime-ports-wrap">
                {ports.map((port) => (
                  <IqujiTag key={`${port.name}:${port.containerPort}`} size="sm" tone="neutral">
                    {port.name} · {port.protocol.toUpperCase()} {port.containerPort}
                  </IqujiTag>
                ))}
              </div>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <section className="iquji-settings-section" aria-label={t("projects.actualRuntimeState")}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-label-with-help">
            <span>{t("projects.actualRuntimeState")}</span>
            <FieldHelp
              label={t("projects.actualRuntimeState")}
              help={t("projects.actualRuntimeStateDesc")}
            />
            {available && runtime?.checkedAt ? (
              <span className="ops-section-inline-meta">
                {t("projects.checkedAt", {
                  time: new Date(runtime.checkedAt).toLocaleString(locale),
                })}
              </span>
            ) : null}
          </h2>
        </div>
        <div className="iquji-settings-section__actions">
          <IqujiDropdownMenu
            ariaLabel={t("projects.runOperations")}
            trigger={
              <IqujiButton
                compact
                variant="secondary"
                iconStart={<IqujiIcon decorative name="sliders-horizontal" size={14} />}
                data-ops-guide-action={
                  hasRunning && !operation.operationId ? "application_restart" : undefined
                }
                disabled={operation.isPending || (!operation.operationId && (!available || dirty))}
              >
                {t("projects.runOperations")}
              </IqujiButton>
            }
            items={
              operation.operationId
                ? [
                    {
                      key: "retry",
                      label: t("projects.retryLastRunOp"),
                      onSelect: () => setAction(retryAction),
                    },
                  ]
                : [
                    ...(hasStopped
                      ? [
                          {
                            key: "start",
                            label: t("projects.actionStart"),
                            onSelect: () => choose("start"),
                          },
                        ]
                      : []),
                    ...(hasRunning
                      ? [
                          {
                            key: "stop",
                            label: t("projects.actionStop"),
                            onSelect: () => choose("stop"),
                          },
                        ]
                      : []),
                    {
                      key: "restart",
                      label: t("projects.actionRestart"),
                      disabled: !hasRunning,
                      onSelect: () => choose("restart"),
                    },
                    { kind: "separator", key: "separator" },
                    {
                      key: "uninstall",
                      label: hasActiveRoutes
                        ? t("projects.uninstallServiceDisableRoutesFirst")
                        : t("projects.actionUninstall"),
                      disabled: hasActiveRoutes,
                      tone: "danger",
                      onSelect: () => choose("uninstall"),
                    },
                  ]
            }
          />
        </div>
      </header>

      <div className="ops-stack">
        {loading && !runtime ? (
          <SectionSkeleton label={t("projects.checkingRemoteSwarm")} columns={4} />
        ) : null}
        {error ? (
          <IqujiDiagnosticBanner
            title={t("projects.readRuntimeStateFailed")}
            description={errorMessage(error)}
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
                ? operationErrorMessage(runtime.unavailableReason)
                : t("projects.checkConfigPrompt")
            }
            tone="info"
          />
        ) : null}
        {available && dirty ? (
          <IqujiDiagnosticBanner
            compact
            tone="warning"
            title={t("projects.saveFirstRunOpPrompt")}
          />
        ) : null}

        {runtime && (rows.length > 0 || available) ? (
          <IqujiAsyncStateFrame
            className="ops-runtime-table"
            state={loading ? "refreshing" : "ready"}
            refreshLabel={t("projects.checkingRemoteSwarm")}
          >
            <IqujiDataTable
              columns={columns}
              data={
                selectedServiceSlotKey
                  ? [...rows].sort(
                      (a, b) =>
                        Number(b.slotKey === selectedServiceSlotKey) -
                        Number(a.slotKey === selectedServiceSlotKey),
                    )
                  : rows
              }
              label={t("projects.serviceTableLabel")}
              rowKey={(row) => row.slotKey}
              busy={loading}
              emptyTitle={t("projects.emptyServices")}
              emptyBody={t("projects.emptyServicesDesc")}
            />
          </IqujiAsyncStateFrame>
        ) : null}
      </div>

      <IqujiConfirmDialog
        open={action !== null}
        closeLabel={t("projects.closeRunOpConfirm")}
        title={
          action ? t("projects.confirmOpTitle", { action: labels[action] }) : t("common.confirm")
        }
        description={
          action === "uninstall"
            ? t("projects.confirmUninstallDesc")
            : t("projects.confirmOpDesc", { action: action ? labels[action] : "" })
        }
        cancelLabel={t("common.cancel")}
        confirmLabel={
          operation.operationId ? t("common.retry") : action ? labels[action] : t("common.confirm")
        }
        confirmLoading={operation.isPending}
        additionalActions={
          operation.operationId ? (
            <IqujiButton
              compact
              variant="secondary"
              onClick={() =>
                void operation
                  .cancelPending()
                  .then(() => setAction(null))
                  .catch(() => {})
              }
            >
              {t("projects.cancelOldOperation")}
            </IqujiButton>
          ) : undefined
        }
        onConfirm={() => void submit()}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
      />
    </section>
  );
}
