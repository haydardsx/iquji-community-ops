import {
  IqujiButton,
  IqujiEmptyState,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PluginFrontend, PluginInstance, PluginOperation } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  fetchPluginFrontend,
  fetchPluginInstances,
  fetchPluginPackages,
  pluginQueryKey,
  requestPluginOperation,
} from "./api";
import { PluginExtension } from "./PluginExtension";
import { PluginInstanceCard } from "./PluginInstanceCard";
import {
  type PendingPluginOperation,
  PluginInstanceConfirmDialog,
} from "./PluginInstanceConfirmDialog";
import { isMonitoringEnable } from "./plugin-instance-presentation";
import { pluginOperationPayload } from "./plugin-operation-payload";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";
import "./plugin-runtime.css";

type Pending = PendingPluginOperation;

/** 插件实例的增删改查管理视图，提供状态控制、版本升级、配置权限编辑及日志入口。 */
export function PluginInstances({
  pluginId,
  serverId,
  instanceId,
  mode = "manage",
  installServerId,
  installPackageId,
  onInstallClosed,
  fixedServer = false,
  installRole,
  installDriver,
  configureInstanceId,
  compactHeader = false,
  heading,
  onBusyChange,
  showConfigure = true,
  toolbarActions,
}: {
  pluginId: string;
  serverId?: string;
  instanceId?: string;
  mode?: "manage" | "install";
  installServerId?: string;
  installPackageId?: string;
  onInstallClosed?: () => void;
  fixedServer?: boolean;
  installRole?: "runtime" | "build";
  installDriver?: "traefik";
  configureInstanceId?: string;
  compactHeader?: boolean;
  heading?: ReactNode;
  onBusyChange?: (busy: boolean) => void;
  showConfigure?: boolean;
  toolbarActions?: ReactNode;
}) {
  const { t } = useI18n();
  const search = useSearch({ strict: false }) as { operationId?: string };
  const client = useQueryClient();
  const catalog = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const [selectedServer, setServer] = useState(serverId ?? "");
  useEffect(() => {
    setServer(serverId ?? "");
  }, [serverId]);
  const [selectedPackage, setPackage] = useState(installPackageId ?? "");
  const [pending, setPending] = useState<Pending | null>(null);
  const [config, setConfig] = useState("{}");
  const [bindings, setBindings] = useState("[]");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [extension, setExtension] = useState<PluginFrontend | null>(null);
  const [failure, setFailure] = useState<unknown>();
  const [detailBusy, setDetailBusy] = useState<Record<string, boolean>>({});
  const operation = useConfirmedOperation();
  usePluginDetailBusy(
    Boolean(pending || extension || operation.isPending || Object.values(detailBusy).some(Boolean)),
    onBusyChange,
  );
  const packages = (catalog.data?.items ?? []).filter((item) => item.manifest.id === pluginId);
  const selected = packages.find((item) => item.id === selectedPackage) ?? packages.at(-1);
  const pkg = packages.find((item) => item.id === pending?.input.packageId) ?? selected;
  const serverList = servers.data?.items ?? [];
  const targetServer = installServerId || selectedServer || serverId || "";
  const rows = (instances.data?.items ?? []).filter(
    (item) =>
      item.pluginId === pluginId &&
      (!targetServer || item.serverId === targetServer) &&
      (!instanceId || item.id === instanceId),
  );
  const validServer = serverList.some((server) => server.id === targetServer);

  useAutomationScope(
    mode === "install" ? "plugin-install-form" : "plugin-instances",
    targetServer,
    "instances",
    undefined,
    {
      package: {
        run: (id) => {
          if (!packages.some((item) => item.id === id))
            throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
          setPackage(id);
          setPending((current) =>
            current?.input.action === "install_plugin"
              ? { ...current, input: { ...current.input, packageId: id } }
              : current,
          );
        },
      },
    },
    {
      ready: !catalog.isPending && !instances.isPending && !servers.isPending,
      packageId: selected?.id ?? "",
      pluginId,
      instanceId: instanceId ?? (rows.length === 1 ? rows[0].id : ""),
    },
  );

  const [original, setOriginal] = useState("");
  const editable =
    pending &&
    ["install_plugin", "configure_plugin", "upgrade_plugin"].includes(pending.input.action);
  const retryInstall = pending?.input.action === "install_plugin" && Boolean(pending.instance);
  const guard = useEntityEditorGuard({
    open: pending !== null,
    dirty: Boolean(editable) && JSON.stringify([config, bindings, permissions]) !== original,
    pending: operation.isPending,
    onClose: () => {
      void operation.cancelPending().then(() => {
        setPending(null);
        onInstallClosed?.();
      });
    },
  });

  const open = (action: PluginOperation["action"], instance?: PluginInstance) => {
    operation.reset();
    setFailure(undefined);
    const initialConfig =
      installDriver && pluginId === "iquops-tinyslb" && !instance?.canRetryInstall
        ? { ...instance?.config, driver: installDriver }
        : installRole && pluginId === "iquops-deploy" && !instance?.canRetryInstall
          ? { ...instance?.config, role: instance?.config.role === "build" ? "build" : installRole }
          : (instance?.config ?? {});
    setConfig(JSON.stringify(initialConfig, null, 2));
    setBindings(JSON.stringify(instance?.hostBindings ?? [], null, 2));
    setPermissions(instance?.permissions ?? []);
    setOriginal(
      JSON.stringify([
        JSON.stringify(initialConfig, null, 2),
        JSON.stringify(instance?.hostBindings ?? [], null, 2),
        instance?.permissions ?? [],
      ]),
    );
    setPending({
      serverId: instance?.serverId ?? targetServer,
      instance,
      intent:
        pluginId === "iquops-deploy" &&
        installRole === "build" &&
        !instance?.canRetryInstall &&
        instance?.config.role !== "build"
          ? "enable-build"
          : undefined,
      input: {
        action,
        instanceId: instance?.id,
        packageId:
          action === "upgrade_plugin" ? selected?.id : (instance?.packageId ?? selected?.id),
      },
    });
  };

  const confirm = async () => {
    if (!pending) return;
    try {
      const input = pluginOperationPayload(
        pending,
        Boolean(editable),
        config,
        bindings,
        permissions,
        pkg,
      );
      await operation.submit({
        action: input.action,
        targetKind: "server",
        targetId: pending.serverId,
        label: isMonitoringEnable(pluginId, input.action)
          ? t("pluginPurpose.enableMonitoring")
          : pending.intent === "enable-build"
            ? t("pluginPurpose.enableBuild")
            : retryInstall
              ? t("plugins.retryInstall")
              : t(`plugins.${input.action}`),
        create: (key) => requestPluginOperation(pending.serverId, input, key),
      });
      setPending(null);
      await client.invalidateQueries({ queryKey: pluginQueryKey });
      onInstallClosed?.();
    } catch (error) {
      setFailure(error);
    }
  };

  const opened = useRef(false);
  useEffect(() => {
    if (
      mode === "install" &&
      validServer &&
      selected &&
      !catalog.isPending &&
      !instances.isPending &&
      !opened.current
    ) {
      opened.current = true;
      const existing = configureInstanceId
        ? rows.find((instance) => instance.id === configureInstanceId)
        : undefined;
      if (configureInstanceId && !existing) return;
      open(existing && !existing.canRetryInstall ? "configure_plugin" : "install_plugin", existing);
    }
  });

  if (instances.isPending || servers.isPending || (catalog.isPending && mode === "install"))
    return <IqujiLoadingState label={t("pluginRuntime.loading")} />;

  return (
    <section className="ops-stack" data-ops-guide-action="plugin.instances">
      {catalog.error || instances.error || servers.error || (!pending && failure) ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(catalog.error ?? instances.error ?? servers.error ?? failure, t)}
        />
      ) : null}
      {mode === "install" && !pending ? (
        <IqujiButton variant="secondary" onClick={onInstallClosed}>
          {t("common.cancel")}
        </IqujiButton>
      ) : null}

      {mode === "manage" ? (
        <div className="ops-stack">
          {!fixedServer || packages.length > 1 ? (
            <div className="ops-plugin-instance-detail__actions">
              {!fixedServer ? (
                <IqujiSelect
                  compact
                  aria-label={t("pluginRuntime.server")}
                  value={targetServer || null}
                  options={serverList.map((item) => ({ value: item.id, label: item.name }))}
                  onValueChange={(id) => setServer(id ?? "")}
                  data-ops-guide-field="plugin.serverId"
                />
              ) : null}
              {packages.length > 1 ? (
                <IqujiSelect
                  compact
                  aria-label={t("pluginInfrastructure.targetVersion")}
                  value={selected?.id ?? null}
                  options={packages.map((item) => ({
                    value: item.id,
                    label: `v${item.manifest.version}`,
                  }))}
                  onValueChange={(id) => setPackage(id ?? "")}
                  data-ops-guide-field="plugin.packageId"
                />
              ) : null}
            </div>
          ) : null}
          {!rows.length ? (
            <IqujiEmptyState title={t("pluginRuntime.noInstances")} />
          ) : (
            rows.map((instance) => {
              const installed = packages.find((item) => item.id === instance.packageId);
              const server = serverList.find((item) => item.id === instance.serverId);
              return (
                <PluginInstanceCard
                  key={instance.id}
                  instance={instance}
                  title={
                    !fixedServer
                      ? (server?.name ?? instance.serverId)
                      : t("pluginInfrastructure.instance")
                  }
                  metrics={server?.health?.metrics as ServerRuntimeMetrics | undefined}
                  heading={heading}
                  compactHeader={compactHeader}
                  showConfigure={showConfigure}
                  toolbarActions={toolbarActions}
                  operationId={search.operationId}
                  onBusyChange={(busy) =>
                    setDetailBusy((current) =>
                      current[instance.id] === busy ? current : { ...current, [instance.id]: busy },
                    )
                  }
                  selected={instance.id === instanceId}
                  canUpgrade={
                    packages.length > 1 && Boolean(selected) && selected?.id !== instance.packageId
                  }
                  hasExtension={Boolean(
                    installed && !installed.builtin && installed.manifest.frontend,
                  )}
                  onOperation={open}
                  onExtension={() =>
                    void fetchPluginFrontend(instance.id).then(setExtension).catch(setFailure)
                  }
                />
              );
            })
          )}
        </div>
      ) : null}

      {extension ? (
        <PluginExtension
          key={extension.instance.id}
          frontend={extension}
          onClose={() => setExtension(null)}
        />
      ) : null}

      <PluginInstanceConfirmDialog
        pending={pending}
        pkg={pkg}
        serverList={serverList}
        editable={Boolean(editable)}
        retryInstall={retryInstall}
        config={config}
        bindings={bindings}
        permissions={permissions}
        isPending={operation.isPending}
        failure={failure ? errorMessage(failure, t) : null}
        onConfig={setConfig}
        onBindings={setBindings}
        onPermissions={setPermissions}
        onClose={() => guard.close()}
        onConfirm={() => void confirm()}
      />
      {guard.confirmation}
    </section>
  );
}
