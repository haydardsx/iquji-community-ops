import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import type { UseQueryResult } from "@tanstack/react-query";
import { useRef } from "react";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import type { SwarmUninstallImpact } from "@/features/servers/api";
import type { SwarmConnectionMode } from "@/features/servers/swarm-connection";
import { SwarmDepartureImpact } from "@/features/servers/tabs/SwarmDepartureImpact";
import { SwarmInstallFields } from "@/features/servers/tabs/SwarmInstallFields";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";

/** 服务器基础运行组件及 Swarm 集群安装、卸载确认对话框。 */
export function RuntimeComponentDialog({
  open,
  canClose,
  title,
  description,
  confirmText,
  isConfirmDisabled,
  isPending,
  operationId,
  variant,
  server,
  metrics,
  pendingComponent,
  pendingKind,
  pendingState,
  swarmMode,
  managers,
  managerId,
  connectionMode,
  advertiseAddr,
  leavingSwarm,
  swarmImpact,
  waitsForQueue,
  impactBlocked,
  serversError,
  onManagerChange,
  onConnectionModeChange,
  onAdvertiseAddrChange,
  onManagerChanged,
  onCancelPendingOperation,
  onClose,
  onSubmit,
}: {
  open: boolean;
  canClose: boolean;
  title: string;
  description?: string;
  confirmText: string;
  isConfirmDisabled: boolean;
  isPending: boolean;
  operationId?: string | null;
  variant: "primary" | "danger";
  server: Server;
  metrics: ServerRuntimeMetrics;
  pendingComponent?: string;
  pendingKind?: "install" | "uninstall";
  pendingState: {
    tone: "neutral" | "info" | "success" | "warning" | "danger";
    label: string;
  } | null;
  swarmMode: "manager" | "worker";
  managers: Server[];
  managerId: string;
  connectionMode: SwarmConnectionMode;
  advertiseAddr: string;
  leavingSwarm: boolean;
  swarmImpact: UseQueryResult<SwarmUninstallImpact>;
  waitsForQueue: boolean;
  impactBlocked: boolean;
  serversError?: unknown;
  onManagerChange: (value: string) => void;
  onConnectionModeChange: (value: SwarmConnectionMode) => void;
  onAdvertiseAddrChange: (value: string) => void;
  onManagerChanged: () => void;
  onCancelPendingOperation: () => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const cancelButton = useRef<HTMLButtonElement>(null);

  return (
    <FormDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && canClose) onClose();
      }}
      closeLabel={t("servers.closeComponentDialog")}
      title={title}
      description={description}
      className="ops-server-runtime-dialog"
      layout="compact"
      mandatory={!canClose}
      initialFocusRef={cancelButton}
      size="md"
      width={
        pendingComponent === "swarm" && pendingKind === "install"
          ? "min(92vw, 720px)"
          : "min(92vw, 540px)"
      }
      actions={
        <>
          {operationId ? (
            <IqujiButton
              disabled={isPending}
              variant="secondary"
              onClick={onCancelPendingOperation}
            >
              {t("servers.cancelOriginalOp")}
            </IqujiButton>
          ) : null}
          <IqujiButton
            ref={cancelButton}
            disabled={!canClose}
            onClick={onClose}
            variant="secondary"
          >
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            disabled={isConfirmDisabled}
            loading={isPending}
            onClick={onSubmit}
            variant={variant}
          >
            {confirmText}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-form-stack">
        {(pendingComponent !== "swarm" || leavingSwarm) && pendingState ? (
          <dl className="ops-server-runtime-dialog__facts">
            <div>
              <dt>{t("servers.operationTarget")}</dt>
              <dd>{server.name}</dd>
            </div>
            <div>
              <dt>{t("servers.componentStatus")}</dt>
              <dd>
                <IqujiBadge tone={pendingState.tone}>{pendingState.label}</IqujiBadge>
              </dd>
            </div>
          </dl>
        ) : null}

        {pendingComponent === "swarm" && pendingKind === "install" ? (
          <>
            <SwarmInstallFields
              server={{ ...server, health: { ...server.health, metrics } }}
              role={swarmMode}
              managers={managers}
              managerId={managerId}
              connectionMode={connectionMode}
              advertiseAddr={advertiseAddr}
              disabled={isPending || Boolean(operationId)}
              keepExisting={metrics.swarm === true}
              onManagerChange={onManagerChange}
              onConnectionModeChange={onConnectionModeChange}
              onAdvertiseAddrChange={onAdvertiseAddrChange}
              onManagerChanged={onManagerChanged}
            />

            {serversError ? (
              <RequestErrorNotice
                title={t("servers.loadManagersFailed")}
                message={errorMessage(serversError)}
              />
            ) : null}
          </>
        ) : null}

        {leavingSwarm ? (
          <SwarmDepartureImpact
            query={swarmImpact}
            waitsForQueue={waitsForQueue}
            impactBlocked={impactBlocked}
          />
        ) : null}
      </div>
    </FormDialog>
  );
}
