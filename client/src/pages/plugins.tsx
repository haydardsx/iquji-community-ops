import {
  IqujiButton,
  IqujiIconButton,
  IqujiSkeleton,
  IqujiTabs,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { WorkspaceSidebar } from "@/app/shell";
import { workspacePages } from "@/contracts/pages";
import { DeploymentWorkspace } from "@/features/deployments/DeploymentWorkspace";
import { fetchPluginInstances, fetchPluginPackages, pluginQueryKey } from "@/features/plugins/api";
import { CertificateAccountDialog } from "@/features/plugins/CertificateAccountDialog";
import { CertificateSidebar } from "@/features/plugins/CertificateSidebar";
import { CertificateWorkspace } from "@/features/plugins/CertificateWorkspace";
import { DeploymentInstancesDrawer } from "@/features/plugins/DeploymentInstancesDrawer";
import { ExternalPluginWorkspace } from "@/features/plugins/ExternalPluginWorkspace";
import { HealthWorkspace } from "@/features/plugins/HealthWorkspace";
import { PluginResources } from "@/features/plugins/PluginResources";
import { PluginServerSidebar } from "@/features/plugins/PluginServerSidebar";
import { PluginSettings } from "@/features/plugins/PluginSettings";
import { PluginSidebarMaintenanceActions } from "@/features/plugins/PluginSidebarMaintenanceActions";
import { type PluginOption, PluginSwitcher } from "@/features/plugins/PluginSwitcher";
import { PluginWorkspaceEmpty } from "@/features/plugins/PluginWorkspaceEmpty";
import { PluginActionSlot, PluginWorkspaceSlots } from "@/features/plugins/PluginWorkspaceSlots";
import { resolvePluginTarget } from "@/features/plugins/plugin-purpose";
import {
  hasPluginSelection,
  rememberedPluginSelection,
  savePluginSelection,
} from "@/features/plugins/plugin-workspace-preferences";
import { ServerInstanceActions } from "@/features/plugins/ServerInstanceActions";
import { TinySLBWorkspace } from "@/features/plugins/TinySLBWorkspace";
import { bundledWorkspaces } from "@/features/plugins/workspace-registry";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { TunnelsPage } from "./tunnels";
import "@/shared/styles/ops-plugin-workspace.css";

const preferenceKey = "iquops.activePlugin";

const tabKeys: Record<string, OpsMessageKey> = {
  access: "pluginWorkspace.access",
  cluster: "pluginWorkspace.cluster",
  instances: "pluginWorkspace.instances",
  tunnels: "pluginWorkspace.tunnels",
  certificates: "pluginWorkspace.certificates",
  accounts: "pluginWorkspace.accounts",
  readiness: "pluginWorkspace.readiness",
  monitoring: "pluginWorkspace.monitoring",
  extension: "pluginWorkspace.extension",
  deployments: "pluginWorkspace.deployments",
  jenkins: "pluginWorkspace.jenkins",
};
function rememberedPlugin() {
  try {
    return window.localStorage.getItem(preferenceKey) || "";
  } catch {
    return "";
  }
}
export function PluginsPage() {
  const { t } = useI18n();
  const search = useSearch({ from: workspacePages.plugins.path });
  const navigate = useNavigate({ from: workspacePages.plugins.path });
  const packages = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
    refetchInterval: 5000,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const [creatingAccount, setCreatingAccount] = useState(false);

  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [resources, setResources] = useState<HTMLDivElement | null>(null);
  const slots = useMemo(() => ({ actions, resources }), [actions, resources]);
  const registered = bundledWorkspaces.filter((item) =>
    packages.data?.items.some(
      (pkg) =>
        pkg.builtin &&
        pkg.manifest.id === item.id &&
        pkg.manifest.capabilities.includes(item.capability),
    ),
  );
  const external = [
    ...new Map(
      (packages.data?.items ?? [])
        .filter((pkg) => !pkg.builtin)
        .map((pkg) => [pkg.manifest.id, pkg]),
    ).values(),
  ];
  const selectedInstance = instances.data?.items.find((item) => item.id === search.instanceId);
  const remembered = rememberedPlugin();
  const available = (id: string) =>
    registered.some((item) => item.id === id) || external.some((item) => item.manifest.id === id);
  const candidate =
    search.pluginId ||
    selectedInstance?.pluginId ||
    (search.instanceId || (search.tab === "instances" && search.serverId)
      ? ""
      : available(remembered)
        ? remembered
        : (registered[0]?.id ?? external[0]?.manifest.id ?? ""));
  const catalogOnly = search.drawer === "packages" && !search.pluginId && !search.instanceId;
  const known =
    !catalogOnly &&
    (!search.instanceId ||
      Boolean(
        selectedInstance?.pluginId === candidate &&
          (!search.serverId || selectedInstance?.serverId === search.serverId) &&
          packages.data?.items.some(
            (pkg) => pkg.id === selectedInstance?.packageId && pkg.manifest.id === candidate,
          ),
      )) &&
    available(candidate);
  // 显式实例链接需要先核对归属。普通入口无需等待全部实例，后台刷新沿用已有结果。
  const entryError =
    (!packages.data && packages.error) || (search.instanceId && !instances.data && instances.error);
  const loading =
    !entryError && (packages.isPending || Boolean(search.instanceId && instances.isPending));
  const pluginId = candidate;
  const builtin = registered.find((item) => item.id === pluginId);
  useAutomationOpener(
    "certificate.account.create",
    () => setCreatingAccount(true),
    Boolean(known && builtin?.kind === "certificates"),
  );
  const tabs: readonly string[] = builtin?.tabs ?? ["extension"];

  const infrastructureTab =
    builtin?.kind === "deployments" && (search.tab === "instances" || search.tab === "jenkins");
  const tab =
    search.tab && (tabs.includes(search.tab) || infrastructureTab || search.tab === "instances")
      ? search.tab
      : tabs[0];
  const contentTab = infrastructureTab || search.tab === "instances" ? tabs[0] : tab;
  const maintenanceServerId =
    search.serverId ??
    selectedInstance?.serverId ??
    (builtin?.kind === "certificates" &&
    contentTab === "certificates" &&
    !search.domainId &&
    !search.certificateId
      ? servers.data?.items[0]?.id
      : undefined);
  const maintenanceKind =
    (builtin?.kind === "certificates" && contentTab === "certificates") ||
    (builtin?.kind === "monitoring" && contentTab === "monitoring");
  const resolvedMaintenance =
    maintenanceKind && maintenanceServerId && instances.isSuccess
      ? resolvePluginTarget(instances.data.items, pluginId, maintenanceServerId, search.instanceId)
      : undefined;
  const maintenanceInstance = resolvedMaintenance?.mismatch
    ? undefined
    : resolvedMaintenance?.instance;
  const maintenanceServer = servers.data?.items.find((server) => server.id === maintenanceServerId);
  const infrastructureOpen = search.drawer === "install" || infrastructureTab;
  const options: PluginOption[] = [
    ...registered.map((item) => ({
      id: item.id,
      label: t(item.name),
      description: t(item.description),
    })),
    ...external.map((pkg) => ({
      id: pkg.manifest.id,
      label: pkg.manifest.workspace?.title ?? pkg.manifest.name,
      description: pkg.manifest.workspace?.description ?? pkg.manifest.version,
    })),
  ];
  useEffect(() => {
    if (known) {
      try {
        window.localStorage.setItem(preferenceKey, pluginId);
      } catch {
        /* 偏好写入失败不阻断工作区。 */
      }
    }
  }, [known, pluginId]);
  const selectTab = (value: string) => {
    if (tabs.includes(value))
      void navigate({ search: (current) => ({ ...current, pluginId, tab: value }) });
  };
  const queryClient = useQueryClient();
  const openPackages = () => void navigate({ search: { drawer: "packages" } });
  const closeDrawer = () => {
    if (catalogOnly) {
      void navigate({ search: {} });
      return;
    }
    if (infrastructureOpen && builtin?.kind === "deployments") {
      void queryClient.invalidateQueries({ queryKey: ["deployment-eligibility"] });
      void queryClient.invalidateQueries({ queryKey: ["deployment-workspace"] });
    }
    void navigate({
      search: (current) => ({
        ...current,
        drawer: undefined,
        tab: current.drawer === "environment" ? current.tab : contentTab,
        serverId:
          infrastructureOpen && builtin?.kind === "deployments" ? undefined : current.serverId,
        instanceId: infrastructureOpen ? undefined : current.instanceId,
      }),
    });
  };
  useAutomationScope(
    "plugins",
    search.accountId ||
      search.serverId ||
      search.deploymentId ||
      search.applicationId ||
      search.tunnelId ||
      search.certificateId ||
      search.domainId ||
      pluginId,
    tab,
    selectTab,
    undefined,
    {
      pluginId,
      instanceId: search.instanceId || "",
      section: search.section || "applications",
      drawer: infrastructureOpen ? "install" : search.drawer || "",
    },
  );
  const restoredSelection = useRef(false);
  useEffect(() => {
    if (!known || infrastructureOpen || search.drawer) return;
    if (!restoredSelection.current) {
      restoredSelection.current = true;
      if (!hasPluginSelection(search)) {
        const remembered = rememberedPluginSelection(pluginId);
        if (hasPluginSelection(remembered)) {
          void navigate({
            search: { ...remembered, operationId: search.operationId },
            replace: true,
          });
          return;
        }
      }
    }
    savePluginSelection(pluginId, search);
  }, [known, pluginId, search, infrastructureOpen, navigate]);
  const props = {
    tab: contentTab,
    serverId: search.serverId,
    applicationId: search.applicationId,
    deploymentId: search.deploymentId,
    routeId: search.routeId,
    serviceSlotKey: search.serviceSlotKey,
    deploymentPanel: search.deploymentPanel,
    instanceId: search.instanceId,
    projectId: search.projectId,
    domainId: search.domainId,
    section: search.section,
    gatewayPrefill: search.gatewayPrefill,
  };
  return (
    <PluginWorkspaceSlots.Provider value={slots}>
      <div className="ops-workbench-fill ops-plugin-workspace">
        <WorkspaceSidebar>
          <div className="ops-plugin-navigation" data-ops-tutorial="workspace.plugins">
            <header className="ops-master-sidebar__header ops-plugin-navigation__header">
              {loading ? (
                <IqujiSkeleton width="48%" height={16} />
              ) : options.length ? (
                <PluginSwitcher
                  value={pluginId}
                  options={options}
                  onChange={(value) => void navigate({ search: rememberedPluginSelection(value) })}
                />
              ) : (
                <h2 className="ops-master-sidebar__title">{t("pluginWorkspace.title")}</h2>
              )}
              <div className="ops-plugin-navigation__actions">
                <div ref={setActions} />
                {known && !infrastructureOpen && maintenanceInstance && maintenanceServer ? (
                  <PluginActionSlot>
                    <PluginSidebarMaintenanceActions
                      key={maintenanceInstance.id}
                      instance={maintenanceInstance}
                      serverName={maintenanceServer.name}
                    />
                  </PluginActionSlot>
                ) : null}
                {known && builtin?.kind === "deployments" && (
                  <IqujiIconButton
                    compact
                    variant="ghost"
                    icon={
                      <span className="ops-plugin-action-indicator">
                        <IqujiIcon decorative name="server-cog" />
                        <OperationActivityDot scope={{ pluginId }} infrastructure />
                      </span>
                    }
                    label={t("pluginWorkspace.enroll")}
                    data-ops-guide-open="plugin.enroll"
                    onClick={() =>
                      void navigate({ search: (current) => ({ ...current, drawer: "install" }) })
                    }
                  />
                )}
              </div>
            </header>
            <div className="ops-plugin-navigation__resources" ref={setResources}>
              {loading ? (
                <div className="ops-plugin-navigation__loading" aria-hidden="true">
                  <IqujiSkeleton width="100%" height={36} />
                  {[62, 80, 56, 72].map((width) => (
                    <div key={width}>
                      <IqujiSkeleton width={16} height={16} />
                      <IqujiSkeleton width={`${width}%`} height={13} />
                    </div>
                  ))}
                </div>
              ) : !known ? null : builtin?.kind === "certificates" ? (
                <CertificateSidebar
                  accountId={search.accountId}
                  onCreateAccount={() => setCreatingAccount(true)}
                  serverId={search.serverId}
                  tab={contentTab}
                  onSelect={(target) =>
                    void navigate({
                      search: (current) => ({
                        ...current,
                        domainId: undefined,
                        instanceId: undefined,
                        serverId: undefined,
                        certificateId: undefined,
                        accountId: undefined,
                        ...target,
                      }),
                    })
                  }
                />
              ) : builtin?.kind === "access" || builtin?.kind === "tunnels" ? (
                <PluginServerSidebar
                  pluginId={builtin.id}
                  serverId={search.serverId}
                  onSelect={(serverId) =>
                    void navigate({
                      search: (current) => ({
                        ...current,
                        pluginId,
                        tab: tabs[0],
                        serverId,
                        instanceId: undefined,
                        projectId: undefined,
                        applicationId: undefined,
                        deploymentId: undefined,
                        routeId: undefined,
                        tunnelId: undefined,
                        section: undefined,
                        drawer: undefined,
                      }),
                    })
                  }
                />
              ) : builtin?.kind === "monitoring" || !builtin ? (
                <PluginResources
                  key={pluginId}
                  pluginId={pluginId}
                  serverId={search.serverId ?? selectedInstance?.serverId}
                  autoSelect={
                    !search.instanceId &&
                    !search.drawer &&
                    !infrastructureOpen &&
                    (restoredSelection.current ||
                      !hasPluginSelection(rememberedPluginSelection(pluginId)))
                  }
                  onSelect={({ serverId }) =>
                    void navigate({ search: { pluginId, tab: tabs[0], serverId } })
                  }
                />
              ) : null}
            </div>
            <footer className="ops-plugin-navigation__footer">
              <IqujiButton
                variant="ghost"
                className="ops-plugin-navigation__packages"
                iconStart={<IqujiIcon decorative name="layout-dashboard" size={17} />}
                data-ops-guide-open="plugin.packages"
                onClick={openPackages}
              >
                {t("pluginWorkspace.managePackages")}
                <OperationActivityDot scope={{ category: "plugins" }} />
              </IqujiButton>
            </footer>
          </div>
        </WorkspaceSidebar>
        {packages.error || entryError ? (
          <RequestErrorNotice
            title={t("pluginWorkspace.loadFailed")}
            message={errorMessage(packages.error || entryError, t)}
          />
        ) : null}
        <div
          data-ops-guide-tab={tab}
          className={`ops-plugin-workspace__body${builtin?.kind === "tunnels" && contentTab === "tunnels" ? " ops-plugin-workspace__body--tunnels" : ""}`}
        >
          <div
            className={
              known && tabs.length > 1 && builtin?.kind !== "certificates"
                ? "ops-plugin-content-tabs"
                : undefined
            }
          >
            {known && tabs.length > 1 && builtin?.kind !== "certificates" ? (
              <IqujiTabs
                variant="segmented"
                label={
                  options.find((item) => item.id === pluginId)?.label ?? t("pluginWorkspace.title")
                }
                value={contentTab}
                onChange={selectTab}
                tabs={tabs.map((value) => ({ value, label: t(tabKeys[value]) }))}
              />
            ) : null}
          </div>
          {catalogOnly ? null : loading ? (
            <SectionSkeleton label={t("common.loading")} rows={5} columns={3} />
          ) : entryError ? (
            <PluginWorkspaceEmpty
              icon="boxes"
              title={t("pluginWorkspace.loadFailed")}
              action={
                <IqujiButton
                  compact
                  variant="secondary"
                  onClick={() => {
                    if (packages.isError) void packages.refetch();
                    if (search.instanceId && instances.isError) void instances.refetch();
                  }}
                >
                  {t("common.retry")}
                </IqujiButton>
              }
            />
          ) : !known ? (
            <PluginWorkspaceEmpty
              icon="boxes"
              title={t(
                search.instanceId
                  ? "pluginWorkspace.instanceUnavailable"
                  : "pluginWorkspace.missing",
              )}
              action={
                <IqujiButton compact variant="secondary" onClick={openPackages}>
                  {t("pluginWorkspace.managePackages")}
                </IqujiButton>
              }
            />
          ) : builtin?.kind === "access" ? (
            <TinySLBWorkspace {...props} />
          ) : builtin?.kind === "certificates" ? (
            <CertificateWorkspace
              {...props}
              accountId={search.accountId}
              certificateId={search.certificateId}
              operationId={search.operationId}
              onSelect={(certificateId) =>
                void navigate({ search: (current) => ({ ...current, certificateId }) })
              }
            />
          ) : builtin?.kind === "monitoring" ? (
            <HealthWorkspace key={search.serverId ?? "all"} {...props} />
          ) : builtin?.kind === "tunnels" ? (
            <TunnelsPage />
          ) : builtin?.kind === "deployments" ? (
            <DeploymentWorkspace pluginId={pluginId} {...props} />
          ) : (
            <ExternalPluginWorkspace
              key={pluginId}
              pluginId={pluginId}
              instanceId={search.instanceId}
              serverId={search.serverId}
              onSelect={(instanceId) =>
                void navigate({ search: (current) => ({ ...current, instanceId }) })
              }
            />
          )}
        </div>
        {creatingAccount && known && builtin?.kind === "certificates" ? (
          <CertificateAccountDialog
            onClose={() => setCreatingAccount(false)}
            onSaved={(accountId) =>
              void navigate({ search: { pluginId, tab: "accounts", accountId } })
            }
          />
        ) : null}
        {infrastructureOpen && known && builtin?.kind === "deployments" ? (
          <DeploymentInstancesDrawer
            key={`${pluginId}:${search.serverId ?? ""}:${search.instanceId ?? ""}:${search.tab ?? ""}:${search.section ?? ""}`}
            pluginId={pluginId}
            serverId={search.serverId}
            instanceId={search.instanceId}
            initialSection={
              builtin?.kind === "deployments" && search.section === "jenkins-access"
                ? "jenkins-access"
                : search.tab === "jenkins"
                  ? "build"
                  : search.tab === "instances" || search.instanceId
                    ? "instance"
                    : undefined
            }
            open={!search.operationId}
            onClose={closeDrawer}
          />
        ) : null}
        {infrastructureOpen &&
        known &&
        builtin?.kind !== "deployments" &&
        (search.serverId || selectedInstance?.serverId) ? (
          <ServerInstanceActions
            key={JSON.stringify([pluginId, search.serverId, search.instanceId])}
            pluginId={pluginId}
            serverId={search.serverId ?? selectedInstance?.serverId ?? ""}
            instanceId={search.instanceId}
            open={!search.operationId}
            onClose={closeDrawer}
          />
        ) : null}
        <InspectorDrawer
          open={search.drawer === "packages" && !search.operationId}
          onClose={closeDrawer}
          title={t("pluginWorkspace.managePackages")}
          size="xl"
          bodyClassName="ops-plugin-package-drawer"
        >
          {search.drawer === "packages" ? <PluginSettings /> : null}
        </InspectorDrawer>
      </div>
    </PluginWorkspaceSlots.Provider>
  );
}
