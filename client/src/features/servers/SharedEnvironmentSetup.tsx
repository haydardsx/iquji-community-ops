import { IqujiButton, IqujiField, IqujiSelect } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useEffect, useState } from "react";
import type { SharedEnvironmentResource } from "@/contracts/shared-environment";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FormDialog } from "@/shared/ui/form-dialog";
import { installServerComponent, type SwarmInstallInput, uninstallServerComponent } from "./api";
import { swarmMembership } from "./runtime-presentation";
import type { EnvironmentCapability } from "./shared-environment-presentation";
import {
  getSwarmConnectionFacts,
  type SwarmConnectionMode,
  swarmIdentityVerified,
} from "./swarm-connection";
import { swarmAddressError } from "./tabs/SwarmAddressFields";
import { SwarmInstallFields } from "./tabs/SwarmInstallFields";

/** 复用既有受控安装与集群成员流程；不新增卸载、重建或隐式接管动作。 */
export function SharedEnvironmentSetup({
  capability,
  resource,
  server,
  metrics,
  servers,
  onRefresh,
  onBusyChange,
  suspended = false,
}: {
  capability: EnvironmentCapability;
  resource?: SharedEnvironmentResource;
  server: Server;
  metrics: ServerRuntimeMetrics;
  servers: Server[];
  onRefresh: () => void;
  onBusyChange?: (busy: boolean) => void;
  suspended?: boolean;
}) {
  const { t } = useI18n();
  const operation = useConfirmedOperation();
  const [open, setOpen] = useState(false);
  const [uninstallOpen, setUninstallOpen] = useState(false);
  useEffect(() => {
    onBusyChange?.(open);
    return () => onBusyChange?.(false);
  }, [open, onBusyChange]);
  const [mode, setMode] = useState<"manager" | "worker">("manager");
  const [managerId, setManagerId] = useState("");
  const [connectionMode, setConnectionMode] = useState<SwarmConnectionMode>("public");
  const [advertiseAddr, setAdvertiseAddr] = useState("");
  const docker = capability === "container.runtime";
  const installed = resource
    ? resource.status !== "missing"
    : docker
      ? metrics.docker === true
      : metrics.swarm === true;
  const canUninstall = Boolean(installed && resource?.maintenance.canRemove);
  const membership = swarmMembership(metrics);
  const verified = swarmIdentityVerified(metrics);
  const connection = getSwarmConnectionFacts(metrics, t);
  const managers = servers.filter((item) => {
    const state = (item.health?.metrics ?? {}) as ServerRuntimeMetrics;
    return (
      item.id !== server.id &&
      state.ssh === true &&
      state.docker === true &&
      swarmIdentityVerified(state) &&
      state.swarmRole === "manager" &&
      state.swarmControlAvailable === true
    );
  });
  const blocked =
    metrics.ssh !== true
      ? t(metrics.ssh === false ? "servers.sshUnreachable" : "servers.notProbed")
      : !docker && metrics.docker !== true
        ? t(
            metrics.dockerStatus === "missing"
              ? "servers.installDockerFirst"
              : "servers.dockerRequired",
          )
        : "";
  const selectedManager = managers.find((item) => item.id === managerId);
  const managerConnection = getSwarmConnectionFacts(
    (selectedManager?.health?.metrics ?? {}) as ServerRuntimeMetrics,
    t,
  );
  const mismatch =
    metrics.swarm !== true &&
    managerConnection.mode !== "unknown" &&
    managerConnection.mode !== connectionMode;
  const canClose = !operation.isPending && !operation.operationId;
  const disabled =
    Boolean(blocked) ||
    (!docker &&
      ((mode === "worker" && (!selectedManager || mismatch)) ||
        (metrics.swarm !== true && Boolean(swarmAddressError(connectionMode, advertiseAddr, t)))));
  const title = docker
    ? t("environmentOverview.installDocker")
    : metrics.swarm === true
      ? t(verified ? "servers.reverifySwarmCluster" : "servers.associateAndVerifySwarm")
      : t("environmentOverview.setup");
  const showInstall = docker
    ? !installed
    : !installed && (membership === "inactive" || membership === "worker");

  const begin = () => {
    operation.reset();
    setMode(metrics.swarm === true || managers.length ? "worker" : "manager");
    setManagerId(
      managers.find((item) => item.id === metrics.swarmManagerServerId)?.id ??
        (managers.length === 1 ? managers[0].id : ""),
    );
    setConnectionMode(
      metrics.swarm === true && connection.mode === "private" ? "private" : "public",
    );
    setAdvertiseAddr(metrics.swarm === true ? connection.address : server.publicHost || "");
    setOpen(true);
  };
  const submit = async () => {
    if (disabled) return;
    const input: SwarmInstallInput =
      mode === "manager"
        ? { mode, connectionMode, advertiseAddr: advertiseAddr.trim() || undefined }
        : {
            mode,
            managerServerId: managerId,
            connectionMode: metrics.swarm === true ? undefined : connectionMode,
            advertiseAddr: advertiseAddr.trim() || undefined,
          };
    try {
      await operation.submit({
        action: docker ? "install_docker_engine" : "install_docker_swarm",
        targetKind: "server",
        targetId: server.id,
        label: title,
        create: (requestKey) =>
          installServerComponent(server.id, docker ? "docker" : "swarm", input, requestKey),
      });
      setOpen(false);
      onRefresh();
    } catch {
      // 统一操作会话保留幂等身份，并在任务中心呈现失败。
    }
  };

  const uninstall = async () => {
    try {
      await operation.submit({
        action: docker ? "uninstall_docker_engine" : "uninstall_docker_swarm",
        targetKind: "server",
        targetId: server.id,
        label: t(
          docker
            ? "servers.componentEffect.uninstall.docker"
            : "operations.action.uninstall_docker_swarm",
        ),
        create: (requestKey) =>
          uninstallServerComponent(server.id, docker ? "docker" : "swarm", requestKey),
      });
      setUninstallOpen(false);
      onRefresh();
    } catch {
      // 统一操作会话保留幂等身份，并在任务中心呈现失败。
    }
  };

  if (!showInstall && !canUninstall && !open) return null;
  return (
    <>
      {showInstall ? (
        <>
          {blocked ? <span className="ops-environment-blocked">{blocked}</span> : null}
          <IqujiButton onClick={begin} disabled={Boolean(blocked) || operation.isPending}>
            {title}
          </IqujiButton>
        </>
      ) : null}
      {canUninstall ? (
        <IqujiButton
          variant="danger"
          onClick={() => {
            operation.reset();
            setUninstallOpen(true);
          }}
          disabled={operation.isPending}
        >
          {t("servers.confirmUninstall")}
        </IqujiButton>
      ) : null}
      <FormDialog
        open={open && !suspended}
        onOpenChange={(next) => {
          if (!next && canClose) setOpen(false);
        }}
        title={title}
        closeLabel={t("common.close")}
        layout="compact"
        size="md"
        width={docker ? "min(92vw, 480px)" : "min(92vw, 640px)"}
        mandatory={!canClose}
        description={
          docker
            ? t("servers.componentEffect.install.docker")
            : metrics.swarm === true
              ? t(verified ? "servers.reverifyMemberDesc" : "servers.associateMemberDesc", {
                  name: server.name,
                })
              : t(mode === "manager" ? "servers.initManagerDesc" : "servers.joinWorkerDesc", {
                  name: server.name,
                })
        }
        actions={
          <>
            {operation.operationId ? (
              <IqujiButton
                variant="secondary"
                disabled={operation.isPending}
                onClick={() =>
                  void operation
                    .cancelPending()
                    .then(() => setOpen(false))
                    .catch(() => {})
                }
              >
                {t("servers.cancelOriginalOp")}
              </IqujiButton>
            ) : null}
            <IqujiButton variant="secondary" disabled={!canClose} onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={disabled}
              loading={operation.isPending}
              onClick={() => void submit()}
            >
              {t(operation.operationId ? "servers.retrySubmit" : "common.confirm")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-form-stack">
          {docker ? (
            <strong>{server.name}</strong>
          ) : (
            <>
              {metrics.swarm !== true ? (
                <IqujiField label={t("environmentOverview.mode")}>
                  <IqujiSelect
                    disabled={operation.isPending || Boolean(operation.operationId)}
                    value={mode}
                    options={[
                      {
                        value: "worker",
                        label: t("environmentOverview.join"),
                        disabled: !managers.length,
                      },
                      { value: "manager", label: t("environmentOverview.create") },
                    ]}
                    onValueChange={(value) => setMode(value === "worker" ? "worker" : "manager")}
                  />
                </IqujiField>
              ) : null}
              <SwarmInstallFields
                server={{ ...server, health: { ...server.health, metrics } }}
                role={mode}
                managers={managers}
                managerId={managerId}
                connectionMode={connectionMode}
                advertiseAddr={advertiseAddr}
                disabled={operation.isPending || Boolean(operation.operationId)}
                keepExisting={metrics.swarm === true}
                onManagerChange={setManagerId}
                onConnectionModeChange={setConnectionMode}
                onAdvertiseAddrChange={setAdvertiseAddr}
                onManagerChanged={onRefresh}
              />
            </>
          )}
        </div>
      </FormDialog>
      <IqujiConfirmDialog
        open={uninstallOpen}
        title={t("servers.uninstallComponent")}
        description={t(
          docker
            ? "servers.componentEffect.uninstall.docker"
            : "operations.action.uninstall_docker_swarm",
        )}
        closeLabel={t("common.close")}
        cancelLabel={t("common.cancel")}
        confirmLabel={
          operation.operationId ? t("servers.retryConfirm") : t("servers.confirmUninstall")
        }
        confirmLoading={operation.isPending}
        mandatory={Boolean(operation.operationId)}
        onOpenChange={(next) => {
          if (!next && !operation.operationId && !operation.isPending) setUninstallOpen(false);
        }}
        onConfirm={() => void uninstall()}
      />
    </>
  );
}
