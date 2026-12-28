import { IqujiButton, IqujiDropdownMenu, IqujiIconButton } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMemo, useState } from "react";
import type { ApplicationRuntime } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { runApplicationAction } from "./api";

type Action = "start" | "stop" | "restart" | "uninstall";

export function ApplicationRuntimeActions({
  applicationId,
  runtime,
  onChanged,
  dirty,
  serviceSlotKey,
  onTerminal,
}: {
  applicationId: string;
  runtime?: ApplicationRuntime;
  onChanged: () => void;
  dirty: boolean;
  serviceSlotKey?: string;
  onTerminal?: () => void;
}) {
  const { t } = useI18n();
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
        create: (requestKey) =>
          runApplicationAction(applicationId, action, requestKey, serviceSlotKey),
      });
      setAction(null);
      onChanged();
    } catch {
      /* 由统一操作反馈保留重试入口。 */
    }
  };

  return (
    <>
      <IqujiDropdownMenu
        ariaLabel={t(serviceSlotKey ? "projects.runServiceOperations" : "projects.runOperations")}
        trigger={
          <IqujiIconButton
            label={t(serviceSlotKey ? "projects.runServiceOperations" : "projects.runOperations")}
            icon={
              <OpsIcon
                decorative
                name="sliders-horizontal"
                size={14}
                strokeWidth={1.75}
                style={{ transform: "rotate(90deg)" }}
              />
            }
            data-ops-guide-action={
              hasRunning && !operation.operationId ? "application_restart" : undefined
            }
            disabled={operation.isPending || (!operation.operationId && (!available || dirty))}
          />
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
                ...(onTerminal
                  ? [
                      {
                        key: "terminal",
                        label: t("terminal.container"),
                        icon: <OpsIcon decorative name="terminal" size={16} />,
                        disabled: !runtime?.services.some((service) =>
                          service.tasks.some((task) => task.status === "running"),
                        ),
                        onSelect: onTerminal,
                      },
                      { kind: "separator" as const, key: "terminal-separator" },
                    ]
                  : []),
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
                  label: t("projects.actionUninstall"),
                  tone: "danger",
                  onSelect: () => choose("uninstall"),
                },
              ]
        }
      />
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
    </>
  );
}
