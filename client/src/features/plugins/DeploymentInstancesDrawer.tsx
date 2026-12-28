import {
  IqujiBadge,
  IqujiDialog,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { fetchServerHealth, fetchServers, probeServerRuntime } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { CopyButton } from "@/shared/ui/copy-button";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances, fetchPluginPackages, pluginQueryKey } from "./api";
import { PluginInfraSidebar } from "./PluginInfraSidebar";
import { PluginInstances } from "./PluginInstances";
import { PluginServerInstance } from "./PluginServerInstance";
import {
  aggregatePurposeState,
  pluginProbeChecks,
  pluginPurposes,
  purposeStatus,
  resolvePluginTarget,
} from "./plugin-purpose";

import "./plugin-infrastructure.css";

type Installation = {
  serverId: string;
  role?: "runtime" | "build";
  instanceId?: string;
};

function rememberedServer(pluginId: string) {
  try {
    return localStorage.getItem(`ops.plugin-server.${pluginId}`) ?? "";
  } catch {
    return "";
  }
}

/** 每台服务器直接管理一个真实插件实例，能力配置通过原确认链路修改。 */
export function DeploymentInstancesDrawer({
  pluginId,
  open,
  onClose,
  serverId,
  instanceId,
  initialSection,
}: {
  pluginId: string;
  open: boolean;
  onClose: () => void;
  serverId?: string;
  instanceId?: string;
  initialSection?: "instance" | "build" | "jenkins-access";
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [guideContainer, setGuideContainer] = useState<HTMLDivElement | null>(null);
  const [explicitTarget, setExplicitTarget] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedServer, setSelectedServer] = useState(
    serverId ?? (instanceId ? "" : rememberedServer(pluginId)),
  );
  const [installation, setInstallation] = useState<Installation | null>(null);
  const [packageId, setPackageId] = useState("");
  const [editingInstance, setEditingInstance] = useState(false);
  const [editingRuntime, setEditingRuntime] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<unknown>();
  const busy = Boolean(installation) || editingInstance || editingRuntime;

  useEffect(() => {
    setSelectedServer(serverId ?? (instanceId ? "" : rememberedServer(pluginId)));
    setExplicitTarget(true);
  }, [pluginId, serverId, instanceId]);

  const packages = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
    enabled: open,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers, enabled: open });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    enabled: open,
    refetchInterval: open ? 5000 : false,
  });
  const all = servers.data?.items ?? [];
  const allInstances = instances.data?.items ?? [];

  const requested = resolvePluginTarget(
    allInstances,
    pluginId,
    explicitTarget ? serverId : selectedServer,
    explicitTarget ? instanceId : undefined,
  );
  const fallback = (explicitTarget ? requested.instance?.serverId : undefined) ?? all[0]?.id ?? "";
  const activeServerId = all.some((server) => server.id === selectedServer)
    ? selectedServer
    : explicitTarget && serverId
      ? serverId
      : explicitTarget && instanceId && !requested.instance
        ? ""
        : fallback;
  const target = resolvePluginTarget(
    allInstances,
    pluginId,
    activeServerId,
    explicitTarget ? instanceId : undefined,
  );
  const mismatch = instances.isSuccess && target.mismatch;
  const current = mismatch ? undefined : all.find((server) => server.id === activeServerId);
  const currentInstance = target.instance;
  const health = useQuery({
    queryKey: ["server-health", current?.id],
    queryFn: () => fetchServerHealth(current?.id ?? ""),
    enabled: open && Boolean(current),
    refetchInterval: open ? 15000 : false,
  });
  const metrics = (health.data?.serverHealth?.metrics ?? current?.health?.metrics) as
    | ServerRuntimeMetrics
    | undefined;
  const purposeRows = pluginPurposes(
    pluginId,
    currentInstance,
    metrics,
    undefined,
    health.data?.serverHealth?.checks ?? pluginProbeChecks(current?.health?.checks),
  );
  const status = purposeStatus(aggregatePurposeState(purposeRows));
  const ready = servers.isSuccess && instances.isSuccess && packages.isSuccess;
  const rows = all.filter((server) =>
    `${server.name} ${server.publicHost ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selectServer = (id: string) => {
    if (busy) return;
    setSelectedServer(id);
    setExplicitTarget(false);
    setProbeError(undefined);
    try {
      localStorage.setItem(`ops.plugin-server.${pluginId}`, id);
    } catch {
      /* 偏好不可写不影响管理操作。 */
    }
  };
  const begin = (role?: "runtime" | "build", existing?: PluginInstance) => {
    if (!current || busy) return;
    setInstallation({ serverId: current.id, role, instanceId: existing?.id });
  };
  const refresh = async () => {
    if (!current) return;
    setProbing(true);
    setProbeError(undefined);
    try {
      await probeServerRuntime(current.id);
      await Promise.all(
        [
          "servers",
          "server-health",
          "plugins",
          "shared-environment",
          "monitoring-swarm",
          "monitoring-agents",
          "monitoring-servers",
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    } catch (error) {
      setProbeError(error);
    } finally {
      setProbing(false);
    }
  };

  useAutomationScope(
    "plugin-install",
    pluginId,
    "install",
    undefined,
    {
      package: {
        value: packageId,
        run: (id) => {
          if (!packages.data?.items.some((item) => item.id === id && item.manifest.id === pluginId))
            throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
          setPackageId(id);
        },
      },
      server: {
        value: activeServerId,
        run: (id) => {
          if (busy || !ready || !all.some((server) => server.id === id))
            throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
          selectServer(id);
        },
      },
    },
    {
      ready,
      instanceId: currentInstance?.id ?? "",
      section: "instance",
      purpose: "instance",
    },
  );

  return (
    <IqujiDialog
      className="ops-plugin-infrastructure"
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t("pluginInfrastructure.title")}
      closeLabel={t("common.close")}
      size="lg"
    >
      {open && guideContainer ? <ActionGuideCard container={guideContainer} /> : null}
      <div
        ref={setGuideContainer}
        className="ops-plugin-infra-split"
        data-ops-guide-action="plugin.install-list"
      >
        <aside className="ops-plugin-infra-split__sidebar">
          <PluginInfraSidebar
            pluginId={pluginId}
            servers={rows}
            instances={allInstances}
            selectedServer={current?.id ?? ""}
            selectedInstance={currentInstance?.id}
            search={search}
            isLoading={servers.isPending || instances.isPending}
            disabled={busy}
            currentMetrics={metrics}
            currentChecks={
              health.data?.serverHealth?.checks ?? pluginProbeChecks(current?.health?.checks)
            }
            onSearchChange={setSearch}
            onSelect={selectServer}
          />
        </aside>
        <section className="ops-plugin-infra-split__main">
          {servers.error || instances.error || packages.error || probeError ? (
            <RequestErrorNotice
              title={t("pluginWorkspace.loadFailed")}
              message={errorMessage(
                servers.error ?? instances.error ?? packages.error ?? probeError,
                t,
              )}
            />
          ) : null}
          {servers.isPending || instances.isPending ? (
            <IqujiLoadingState label={t("common.loading")} />
          ) : !current ? (
            <IqujiEmptyState
              title={t(mismatch ? "pluginPurpose.targetMissing" : "common.noData")}
              body={t(mismatch ? "pluginPurpose.targetMissingHint" : "pluginRuntime.addServer")}
            />
          ) : (
            <div className="ops-plugin-infra-pane" data-ops-guide-object={current.id}>
              <header className="ops-plugin-infra-header">
                <div className="ops-plugin-infra-header__identity">
                  <div className="ops-plugin-infra-header__name">
                    <h2>{current.name}</h2>
                    <IqujiBadge className="ops-plugin-infra-status" tone={status.tone}>
                      {t(status.label)}
                    </IqujiBadge>
                  </div>
                  <div className="ops-plugin-infra-header__address">
                    <code>{current.publicHost || "—"}</code>
                    {current.publicHost && (
                      <CopyButton
                        key={current.id}
                        value={current.publicHost}
                        label={t("pluginInfrastructure.address")}
                      />
                    )}
                  </div>
                </div>
                <div className="ops-plugin-infra-header__actions">
                  <IqujiIconButton
                    compact
                    variant="ghost"
                    disabled={busy || probing}
                    aria-busy={probing}
                    label={t("pluginPurpose.refresh")}
                    onClick={() => void refresh()}
                    data-ops-guide-action="server.reprobe"
                    icon={<IqujiIcon decorative name={probing ? "loader" : "refresh"} size={16} />}
                  />
                </div>
              </header>
              <PluginServerInstance
                key={`${pluginId}:${current.id}`}
                pluginId={pluginId}
                server={current}
                servers={all}
                instance={currentInstance}
                rows={purposeRows}
                metrics={metrics}
                disabled={busy || !ready}
                initialSection={initialSection}
                onInstall={() => begin("runtime")}
                onBuild={() => begin("build", currentInstance)}
                onInspectEnvironment={() =>
                  void navigate({
                    to: "/servers",
                    search: {
                      serverId: current.id,
                      tab: "runtime",
                      resource: "docker",
                    },
                  })
                }
                onInstanceBusy={setEditingInstance}
                onRuntimeBusy={setEditingRuntime}
              />
            </div>
          )}
          {installation ? (
            <PluginInstances
              key={`${installation.serverId}:${installation.role ?? "default"}`}
              pluginId={pluginId}
              mode="install"
              installServerId={installation.serverId}
              installPackageId={packageId}
              installRole={installation.role}
              configureInstanceId={installation.instanceId}
              serverId={installation.serverId}
              onInstallClosed={() => setInstallation(null)}
            />
          ) : null}
        </section>
      </div>
    </IqujiDialog>
  );
}
