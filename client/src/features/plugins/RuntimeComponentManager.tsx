import { IqujiBadge, IqujiButton, useIqujiNotification } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { OperationRun, Page, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { operationActionLabel } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "@/features/servers/tabs/ServerRuntimeDialog.css";
import {
  fetchServers,
  fetchSwarmUninstallImpact,
  installMonitoringAgent,
  installServerComponent,
  type ServerRuntimeComponent,
  type SwarmInstallInput,
  uninstallMonitoringAgent,
  uninstallServerComponent,
} from "@/features/servers/api";
import {
  getRuntimeComponents,
  runtimeComponentPresentation,
  swarmLeavePresentation,
  swarmMembership,
} from "@/features/servers/runtime-presentation";
import {
  getSwarmConnectionFacts,
  type SwarmConnectionMode,
  swarmIdentityVerified,
} from "@/features/servers/swarm-connection";
import { swarmUninstallWaitsForTask } from "@/features/servers/swarm-uninstall-queue";
import { ServerActiveRunsBanner } from "@/features/servers/tabs/ServerActiveRunsBanner";
import { ServerOperationHistory } from "@/features/servers/tabs/ServerOperationHistory";
import { ServerSwarmDepartureNotice } from "@/features/servers/tabs/ServerSwarmDepartureNotice";
import { ServerSwarmRebuild } from "@/features/servers/tabs/ServerSwarmRebuild";
import { swarmAddressError } from "@/features/servers/tabs/SwarmAddressFields";
import { RuntimeComponentDialog } from "./RuntimeComponentDialog";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";
import "./plugin-runtime.css";

type Component = Exclude<ServerRuntimeComponent, "frps"> | "agent";
type Action = {
  component: Component;
  kind: "install" | "uninstall";
  title?: string;
};
const actionName: Record<Component, string> = {
  docker: "docker_engine",
  swarm: "docker_swarm",
  traefik: "traefik_gateway",
  jenkins: "jenkins",
  agent: "monitoring_agent",
};

export function RuntimeComponentManager({
  scope = "server",
  metrics,
  onRefresh,
  server,
  deploymentRole = "runtime",
  compactHeader = false,
  onBusyChange,
}: {
  scope?: "server" | "health" | "deploy" | "shared";
  server: Server;
  metrics: ServerRuntimeMetrics;
  onRefresh: () => void;
  deploymentRole?: "runtime" | "build";
  compactHeader?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState<Action | null>(null);
  const [cancelRun, setCancelRun] = useState<OperationRun | null>(null);
  const notify = useIqujiNotification();
  const [swarmMode, setSwarmMode] = useState<"manager" | "worker">("manager");
  const [managerId, setManagerId] = useState("");
  const [connectionMode, setConnectionMode] = useState<SwarmConnectionMode>("public");
  const [advertiseAddr, setAdvertiseAddr] = useState(server.publicHost || "");
  const connection = getSwarmConnectionFacts(metrics, t);
  const operation = useConfirmedOperation();
  usePluginDetailBusy(Boolean(pending || cancelRun || operation.isPending), onBusyChange);
  const servers = useQuery({
    queryKey: ["servers"],
    queryFn: fetchServers,
  });
  const swarmImpact = useQuery({
    queryKey: ["swarm-uninstall-impact", server.id],
    queryFn: () => fetchSwarmUninstallImpact(server.id),
    enabled: pending?.component === "swarm" && pending.kind === "uninstall",
    staleTime: 0,
  });
  const pluginId = {
    server: "",
    shared: "",
    health: "iquops-health",
    deploy: "iquops-deploy",
  }[scope];
  const runs = useQuery({
    queryKey: ["operation-runs", "server", server.id, scope],
    queryFn: () =>
      fetchJson<Page<OperationRun>>(
        `operations/runs?serverId=${encodeURIComponent(server.id)}&section=server-runtime&${pluginId ? `pluginId=${pluginId}` : "navigation=servers"}`,
      ),
    refetchInterval: (query) =>
      query.state.data?.items.some((run) => run.status === "queued" || run.status === "running")
        ? 2000
        : false,
  });
  const activeRuns = (runs.data?.items ?? []).filter(
    (run) => run.status === "queued" || run.status === "running",
  );
  const cancel = useMutation({
    mutationFn: async () => {
      if (!cancelRun) throw new Error(t("servers.cancelMissingOp"));
      return fetchJson<OperationRun>(`operations/runs/${cancelRun.id}/cancel`, { method: "POST" });
    },
    onSuccess: (run) => {
      setCancelRun(null);
      notify.open({
        title:
          run.status === "cancelled"
            ? t("servers.oldOpCancelled")
            : t("servers.cancelReqSubmitted"),
        tone: "info",
      });
      void runs.refetch();
      onRefresh();
    },
    onError: (error) =>
      notify.open({
        title: t("servers.cancelOldOpFailed"),
        description: errorMessage(error),
        tone: "danger",
        duration: 0,
      }),
  });
  const managers = (servers.data?.items ?? []).filter((item) => {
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
  const owned = {
    server: ["ssh"],
    shared: ["docker", "swarm"],
    deploy: deploymentRole === "build" ? ["jenkins"] : [],
    health: ["agent"],
  }[scope];
  const components = getRuntimeComponents(metrics, t)
    .filter((item): item is typeof item & { key: Component | "ssh" } => item.key !== "frps")
    .filter((item) => owned.includes(item.key));

  const reason = (component: Component, uninstall: boolean) => {
    if (metrics.ssh !== true)
      return metrics.ssh === false ? t("servers.sshUnreachable") : t("servers.notProbed");
    if (!uninstall && component !== "docker" && component !== "agent" && metrics.docker !== true)
      return metrics.dockerStatus === "missing"
        ? t("servers.installDockerFirst")
        : t("servers.dockerRequired");
    if (
      !uninstall &&
      component === "traefik" &&
      (!swarmIdentityVerified(metrics) ||
        metrics.swarmRole !== "manager" ||
        metrics.swarmControlAvailable !== true)
    ) {
      return t("servers.manageableSwarmManagerRequired");
    }
    if (
      uninstall &&
      component === "docker" &&
      (metrics.swarm || metrics.traefik || metrics.frpsManagedPresent || metrics.jenkins)
    ) {
      return t("servers.uninstallDependenciesFirst");
    }
    return "";
  };

  const submit = async () => {
    if (!pending) return;
    const input: SwarmInstallInput =
      swarmMode === "manager"
        ? { mode: "manager", connectionMode, advertiseAddr: advertiseAddr.trim() || undefined }
        : {
            mode: "worker",
            connectionMode: metrics.swarm === true ? undefined : connectionMode,
            managerServerId: managerId,
            advertiseAddr: advertiseAddr.trim() || undefined,
          };
    try {
      await operation.submit({
        action: `${pending.kind}_${actionName[pending.component]}`,
        targetKind: "server",
        targetId: server.id,
        label: pendingTitle,
        create: (requestKey) =>
          pending.component === "agent"
            ? pending.kind === "install"
              ? installMonitoringAgent(server.id, requestKey)
              : uninstallMonitoringAgent(server.id, requestKey)
            : pending.kind === "install"
              ? installServerComponent(server.id, pending.component, input, requestKey)
              : uninstallServerComponent(server.id, pending.component, requestKey),
      });
      setPending(null);
      onRefresh();
    } catch {
      /* 统一操作链路已呈现失败。 */
    }
  };

  const isVerified = swarmIdentityVerified(metrics);
  const openSwarm = (mode: "manager" | "worker") => {
    operation.reset();
    setSwarmMode(mode);
    const currentManager = managers.find((item) => item.id === metrics.swarmManagerServerId);
    setManagerId(currentManager?.id ?? (managers.length === 1 ? managers[0].id : ""));
    const modeChoice =
      metrics.swarm === true && connection.mode === "private" ? "private" : "public";
    setConnectionMode(modeChoice);
    setAdvertiseAddr(metrics.swarm === true ? connection.address : server.publicHost || "");
    const title =
      mode === "manager"
        ? t("servers.createSwarmCluster")
        : metrics.swarm === true
          ? isVerified
            ? t("servers.reverifySwarmCluster")
            : t("servers.associateAndVerifySwarm")
          : t("servers.joinExistingSwarm");
    setPending({ component: "swarm", kind: "install", title });
  };
  const selectedManager = managers.find((item) => item.id === managerId);
  const managerConnection = getSwarmConnectionFacts(
    (selectedManager?.health?.metrics ?? {}) as ServerRuntimeMetrics,
    t,
  );
  const managerModeMismatch =
    metrics.swarm !== true &&
    managerConnection.mode !== "unknown" &&
    managerConnection.mode !== connectionMode;
  const membership = swarmMembership(metrics);
  const swarmLeave = swarmLeavePresentation(metrics, t);
  const canClose = !operation.isPending && !operation.operationId;
  const pendingTitle = pending
    ? (pending.title ?? operationActionLabel(`${pending.kind}_${actionName[pending.component]}`, t))
    : "";
  const pendingState = pending ? runtimeComponentPresentation(metrics, pending.component, t) : null;
  const leavingSwarm = pending?.component === "swarm" && pending.kind === "uninstall";
  const waitsForQueue = swarmUninstallWaitsForTask(swarmImpact.data);
  const impactBlocked = Boolean(swarmImpact.data?.blocked && !waitsForQueue);
  const isConfirmDisabled =
    (leavingSwarm &&
      (swarmImpact.isFetching || swarmImpact.isError || !swarmImpact.data || impactBlocked)) ||
    (pending?.component === "swarm" &&
      pending.kind === "install" &&
      swarmMode === "worker" &&
      (!managers.some((item) => item.id === managerId) || managerModeMismatch)) ||
    (pending?.component === "swarm" &&
      pending.kind === "install" &&
      metrics.swarm !== true &&
      Boolean(swarmAddressError(connectionMode, advertiseAddr, t)));
  const confirmText = operation.operationId
    ? t("servers.retrySubmit")
    : leavingSwarm
      ? swarmLeave.confirmLabel
      : pending?.component === "swarm"
        ? swarmMode === "manager"
          ? t("servers.createCluster")
          : metrics.swarm === true
            ? isVerified
              ? t("servers.reverify")
              : t("servers.associateAndVerify")
            : t("servers.joinCluster")
        : pending?.kind === "uninstall"
          ? t("servers.confirmUninstall")
          : pending?.component === "agent"
            ? t("pluginPurpose.enableMonitoring")
            : t("servers.confirmInstall");

  if (!components.length) return null;
  return (
    <div className="ops-stack">
      <section className="iquji-settings-section">
        {!compactHeader ? (
          <header className="iquji-settings-section__header">
            <div>
              <h2>
                {t(
                  scope === "shared"
                    ? "sharedEnvironment.maintenance"
                    : scope === "server"
                      ? "servers.runtimeTitle"
                      : scope === "deploy"
                        ? "pluginInfrastructure.runtimeEnvironment"
                        : `pluginRuntime.${scope}`,
                )}
              </h2>
            </div>
            <div className="iquji-settings-section__actions">
              <ServerOperationHistory serverId={server.id} pluginId={pluginId || undefined} />
            </div>
          </header>
        ) : null}
        <div className="iquji-settings-section__rows ops-runtime-rows">
          {runs.isError || activeRuns.length ? (
            <div className="ops-runtime-rows__notices">
              {runs.isError ? (
                <RequestErrorNotice
                  title={t("servers.opStatusFailed")}
                  message={errorMessage(runs.error)}
                />
              ) : null}
              {activeRuns.length ? (
                <ServerActiveRunsBanner
                  runs={activeRuns}
                  disabled={cancel.isPending || operation.isPending}
                  onCancel={setCancelRun}
                />
              ) : null}
            </div>
          ) : null}

          {/* 组件能力与集群成员关系分别展示操作入口。 */}
          <div className="ops-service-list">
            {components.map((item) => {
              const ready = metrics[item.key] === true;
              const presentation = runtimeComponentPresentation(metrics, item.key, t);
              const blocked =
                item.key === "ssh" || scope === "deploy" ? "" : reason(item.key, ready);
              return (
                <div className="ops-service-row" key={item.key}>
                  <div className="ops-service-row__lead">
                    <span className="ops-service-row__icon">
                      <IqujiIcon decorative name={item.icon} size={15} />
                    </span>
                    <span className="ops-service-row__name">{item.label}</span>
                  </div>

                  <div className="ops-service-row__meta">
                    <div className="ops-stack">
                      {item.desc !== presentation.label ? (
                        <span className="ops-service-row__desc">{item.desc}</span>
                      ) : null}
                      {item.key === "swarm" && !ready ? (
                        <ServerSwarmDepartureNotice server={server} metrics={metrics} />
                      ) : null}
                      {item.key === "swarm" &&
                      (membership === "manager" || membership === "worker") ? (
                        <span className="ops-muted ops-text-caption">{connection.label}</span>
                      ) : null}
                    </div>
                    {blocked ? <span className="ops-service-row__blocked">({blocked})</span> : null}
                  </div>

                  <div className="ops-service-row__action">
                    <IqujiBadge tone={presentation.tone}>{presentation.label}</IqujiBadge>
                    {compactHeader && scope === "health" ? (
                      <ServerOperationHistory serverId={server.id} pluginId={pluginId} />
                    ) : null}
                    {item.key === "swarm" ? (
                      <>
                        {scope !== "shared" &&
                        membership === "manager" &&
                        isVerified &&
                        metrics.swarmControlAvailable === true ? (
                          <ServerSwarmRebuild
                            server={{ ...server, health: { ...server.health, metrics } }}
                            disabled={Boolean(blocked) || operation.isPending}
                            onChanged={onRefresh}
                          />
                        ) : null}
                        {membership === "inactive" || membership === "worker" ? (
                          <IqujiButton
                            compact
                            variant={
                              ready && isVerified
                                ? "secondary"
                                : managers.length
                                  ? "primary"
                                  : "secondary"
                            }
                            disabled={Boolean(reason("swarm", false)) || operation.isPending}
                            onClick={() => openSwarm("worker")}
                          >
                            {ready
                              ? isVerified
                                ? t("servers.reverify")
                                : t("servers.associateAndVerify")
                              : t("servers.joinExistingCluster")}
                          </IqujiButton>
                        ) : null}
                        {membership === "inactive" ? (
                          <IqujiButton
                            compact
                            variant={managers.length ? "secondary" : "primary"}
                            disabled={Boolean(blocked) || operation.isPending || servers.isPending}
                            onClick={() => openSwarm("manager")}
                          >
                            {t("servers.createNewCluster")}
                          </IqujiButton>
                        ) : scope !== "shared" &&
                          (membership === "incomplete" ||
                            membership === "worker" ||
                            membership === "manager") ? (
                          <IqujiButton
                            compact
                            variant="secondary"
                            disabled={Boolean(blocked) || operation.isPending}
                            onClick={() => {
                              operation.reset();
                              setPending({
                                component: "swarm",
                                kind: "uninstall",
                                title: swarmLeave.label,
                              });
                            }}
                          >
                            {swarmLeave.label}
                          </IqujiButton>
                        ) : null}
                      </>
                    ) : item.key === "ssh" ||
                      (scope === "shared" && ready) ||
                      scope === "deploy" ? null : (
                      <IqujiButton
                        compact
                        disabled={Boolean(blocked) || operation.isPending}
                        variant={ready ? "secondary" : "primary"}
                        onClick={() => {
                          operation.reset();
                          setPending({
                            component: item.key as Component,
                            kind: ready ? "uninstall" : "install",
                          });
                        }}
                      >
                        {ready
                          ? t("servers.uninstallComponent")
                          : item.key === "agent"
                            ? t("pluginPurpose.enableMonitoring")
                            : t("servers.installComponent")}
                      </IqujiButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <IqujiConfirmDialog
        open={cancelRun !== null}
        onOpenChange={(open) => {
          if (!open && !cancel.isPending) setCancelRun(null);
        }}
        closeLabel={t("servers.closeCancelConfirm")}
        cancelLabel={t("common.back")}
        confirmLabel={t("servers.confirmCancel")}
        confirmLoading={cancel.isPending}
        title={t("servers.cancelOldOp")}
        description={
          cancelRun
            ? t("servers.cancelOpDesc", {
                name: server.name,
                action: operationActionLabel(cancelRun.action, t),
              })
            : undefined
        }
        onConfirm={() => cancel.mutate()}
      />

      <RuntimeComponentDialog
        open={pending !== null}
        canClose={canClose}
        title={pendingTitle}
        description={
          pending?.component === "swarm" && pending.kind === "install"
            ? swarmMode === "manager"
              ? t("servers.initManagerDesc", { name: server.name })
              : metrics.swarm === true
                ? isVerified
                  ? t("servers.reverifyMemberDesc", { name: server.name })
                  : t("servers.associateMemberDesc", { name: server.name })
                : t("servers.joinWorkerDesc", { name: server.name })
            : leavingSwarm
              ? swarmLeave.description
              : pending?.component === "agent" && pending.kind === "install"
                ? t("pluginPurpose.monitoringSetup")
                : pending
                  ? t(`servers.componentEffect.${pending.kind}.${pending.component}`)
                  : undefined
        }
        confirmText={confirmText}
        isConfirmDisabled={isConfirmDisabled}
        isPending={operation.isPending}
        operationId={operation.operationId}
        variant={pending?.kind === "uninstall" ? "danger" : "primary"}
        server={server}
        metrics={metrics}
        pendingComponent={pending?.component}
        pendingKind={pending?.kind}
        pendingState={pendingState}
        swarmMode={swarmMode}
        managers={managers}
        managerId={managerId}
        connectionMode={connectionMode}
        advertiseAddr={advertiseAddr}
        leavingSwarm={leavingSwarm}
        swarmImpact={swarmImpact}
        waitsForQueue={waitsForQueue}
        impactBlocked={impactBlocked}
        serversError={servers.isError ? servers.error : undefined}
        onManagerChange={setManagerId}
        onConnectionModeChange={setConnectionMode}
        onAdvertiseAddrChange={setAdvertiseAddr}
        onManagerChanged={() => {
          void servers.refetch();
          onRefresh();
        }}
        onCancelPendingOperation={() =>
          void operation
            .cancelPending()
            .then(() => setPending(null))
            .catch(() => {})
        }
        onClose={() => setPending(null)}
        onSubmit={() => void submit()}
      />
    </div>
  );
}
