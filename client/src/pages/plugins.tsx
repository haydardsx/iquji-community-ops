import { IqujiButton, IqujiIconButton, IqujiTabs } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { WorkspaceSidebar } from "@/app/shell";
import { workspacePages } from "@/contracts/pages";
import { DeploymentWorkspace } from "@/features/deployments/DeploymentWorkspace";
import { fetchPluginInstances, fetchPluginPackages, pluginQueryKey } from "@/features/plugins/api";
import { CertificateAccountDialog } from "@/features/plugins/CertificateAccountDialog";
import { CertificateSidebar } from "@/features/plugins/CertificateSidebar";
import { CertificateWorkspace } from "@/features/plugins/CertificateWorkspace";
import { ExternalPluginWorkspace } from "@/features/plugins/ExternalPluginWorkspace";
import { HealthWorkspace } from "@/features/plugins/HealthWorkspace";
import { PluginInstallDrawer } from "@/features/plugins/PluginInstallDrawer";
import { PluginResources } from "@/features/plugins/PluginResources";
import { PluginSettings } from "@/features/plugins/PluginSettings";
import { type PluginOption, PluginSwitcher } from "@/features/plugins/PluginSwitcher";
import { PluginWorkspaceSlots } from "@/features/plugins/PluginWorkspaceSlots";
import {
  hasPluginSelection,
  rememberedPluginSelection,
  savePluginSelection,
} from "@/features/plugins/plugin-workspace-preferences";
import { TinySLBWorkspace } from "@/features/plugins/TinySLBWorkspace";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { TunnelsPage } from "./tunnels";
import "@/shared/styles/ops-plugin-workspace.css";

const preferenceKey = "iquops.activePlugin";
const builtins = [
  {
    id: "iquops-tinyslb",
    name: "pluginWorkspace.tinyslb",
    description: "pluginCatalog.gatewayDescription",
    tabs: ["access"],
  },
  {
    id: "iquops-frps",
    name: "pluginWorkspace.frps",
    description: "pluginCatalog.frpsDescription",
    tabs: ["tunnels"],
  },
  {
    id: "iquops-cert",
    name: "pluginWorkspace.cert",
    description: "pluginCatalog.certDescription",
    tabs: ["certificates", "accounts"],
  },
  {
    id: "iquops-health",
    name: "pluginWorkspace.health",
    description: "pluginCatalog.healthDescription",
    tabs: ["monitoring"],
  },
  {
    id: "iquops-deploy",
    name: "pluginWorkspace.deploy",
    description: "pluginWorkspace.deployDescription",
    tabs: ["deployments"],
  },
] as const;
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
    return window.localStorage.getItem(preferenceKey) || "iquops-tinyslb";
  } catch {
    return "iquops-tinyslb";
  }
}
export function PluginsPage() {
  const { t } = useI18n();
  const search = useSearch({ from: workspacePages.plugins.path });
  const navigate = useNavigate({ from: workspacePages.plugins.path });
  const packages = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const [creatingAccount, setCreatingAccount] = useState(false);
  useAutomationOpener("certificate.account.create", () => setCreatingAccount(true));
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [resources, setResources] = useState<HTMLDivElement | null>(null);
  const slots = useMemo(() => ({ actions, resources }), [actions, resources]);
  const external = [
    ...new Map(
      (packages.data?.items ?? [])
        .filter((pkg) => !pkg.builtin)
        .map((pkg) => [pkg.manifest.id, pkg]),
    ).values(),
  ];
  const selectedInstance = instances.data?.items.find((item) => item.id === search.instanceId);
  const candidate = search.pluginId || selectedInstance?.pluginId || rememberedPlugin();
  const known =
    builtins.some((item) => item.id === candidate) ||
    external.some((item) => item.manifest.id === candidate);
  const pluginId = known || packages.isPending ? candidate : "iquops-tinyslb";
  const builtin = builtins.find((item) => item.id === pluginId);
  const tabs: readonly string[] = builtin?.tabs ?? ["extension"];
  // 保留旧实例、集群和构建节点深链，实际管理界面统一进入抽屉。
  const infrastructureTab =
    search.tab === "instances" ||
    (pluginId === "iquops-tinyslb" && search.tab === "cluster") ||
    (pluginId === "iquops-deploy" && search.tab === "jenkins");
  const tab = search.tab && (tabs.includes(search.tab) || infrastructureTab) ? search.tab : tabs[0];
  const contentTab = infrastructureTab ? tabs[0] : tab;
  const gatewayStatus = pluginId === "iquops-tinyslb" && search.section === "gateway";
  const infrastructureOpen = search.drawer === "install" || infrastructureTab || gatewayStatus;
  const options: PluginOption[] = [
    ...builtins.map((item) => ({
      id: item.id,
      label: t(item.name),
      description: t(item.description),
    })),
    ...external.map((pkg) => ({
      id: pkg.manifest.id,
      label: pkg.manifest.name,
      description: pkg.manifest.version,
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
  const closeDrawer = () =>
    void navigate({
      search: (current) => ({
        ...current,
        drawer: undefined,
        tab: contentTab,
        section: gatewayStatus ? undefined : current.section,
      }),
    });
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
    instanceId: search.instanceId,
    projectId: search.projectId,
    domainId: search.domainId,
    section: search.section,
  };
  return (
    <PluginWorkspaceSlots.Provider value={slots}>
      <div className="ops-workbench-fill ops-plugin-workspace">
        <WorkspaceSidebar>
          <div className="ops-plugin-navigation" data-ops-tutorial="workspace.plugins">
            <header className="ops-master-sidebar__header ops-plugin-navigation__header">
              <PluginSwitcher
                value={pluginId}
                options={options}
                onChange={(value) => void navigate({ search: rememberedPluginSelection(value) })}
              />
              <div className="ops-plugin-navigation__actions">
                <div ref={setActions} />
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
              </div>
            </header>
            <div className="ops-plugin-navigation__resources" ref={setResources}>
              {pluginId === "iquops-cert" ? (
                <CertificateSidebar
                  accountId={search.accountId}
                  onCreateAccount={() => setCreatingAccount(true)}
                  domainId={search.domainId}
                  instanceId={search.instanceId}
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
              ) : pluginId !== "iquops-frps" ? (
                <PluginResources
                  key={pluginId}
                  pluginId={pluginId}
                  projectId={search.projectId}
                  applicationId={search.applicationId}
                  deploymentId={search.deploymentId}
                  routeId={search.routeId}
                  serviceSlotKey={search.serviceSlotKey}
                  serverId={search.serverId}
                  domainId={search.domainId}
                  onSelect={(target) =>
                    void navigate({
                      search: (current) => ({
                        ...current,
                        applicationId: undefined,
                        serverId: undefined,
                        deploymentId: undefined,
                        routeId: undefined,
                        serviceSlotKey: undefined,
                        certificateId: undefined,
                        instanceId: undefined,
                        section: undefined,
                        ...target,
                        tab: tabs[0],
                      }),
                    })
                  }
                />
              ) : null}
            </div>
            <footer className="ops-plugin-navigation__footer">
              <IqujiButton
                variant="ghost"
                className="ops-plugin-navigation__packages"
                iconStart={<IqujiIcon decorative name="boxes" size={16} />}
                data-ops-guide-open="plugin.packages"
                onClick={() =>
                  void navigate({ search: (current) => ({ ...current, drawer: "packages" }) })
                }
              >
                {t("pluginWorkspace.managePackages")}
                <OperationActivityDot scope={{ category: "plugins" }} />
              </IqujiButton>
            </footer>
          </div>
        </WorkspaceSidebar>
        {packages.error ? (
          <RequestErrorNotice
            title={t("pluginWorkspace.loadFailed")}
            message={errorMessage(packages.error, t)}
          />
        ) : null}
        <div
          data-ops-guide-tab={tab}
          className={`ops-plugin-workspace__body${pluginId === "iquops-frps" && contentTab === "tunnels" ? " ops-plugin-workspace__body--tunnels" : ""}`}
        >
          <div
            className={
              tabs.length > 1 && pluginId !== "iquops-cert" ? "ops-plugin-content-tabs" : undefined
            }
          >
            {tabs.length > 1 && pluginId !== "iquops-cert" ? (
              <IqujiTabs
                label={
                  options.find((item) => item.id === pluginId)?.label ?? t("pluginWorkspace.title")
                }
                value={contentTab}
                onChange={selectTab}
                tabs={tabs.map((value) => ({ value, label: t(tabKeys[value]) }))}
              />
            ) : null}
          </div>
          {pluginId === "iquops-tinyslb" ? (
            <TinySLBWorkspace {...props} />
          ) : pluginId === "iquops-cert" ? (
            <CertificateWorkspace
              {...props}
              accountId={search.accountId}
              certificateId={search.certificateId}
              operationId={search.operationId}
              onSelect={(certificateId) =>
                void navigate({ search: (current) => ({ ...current, certificateId }) })
              }
            />
          ) : pluginId === "iquops-health" ? (
            <HealthWorkspace key={search.serverId ?? "all"} {...props} />
          ) : pluginId === "iquops-frps" ? (
            <TunnelsPage />
          ) : pluginId === "iquops-deploy" ? (
            <DeploymentWorkspace {...props} />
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
        {creatingAccount ? (
          <CertificateAccountDialog
            onClose={() => setCreatingAccount(false)}
            onSaved={(accountId) =>
              void navigate({ search: { pluginId: "iquops-cert", tab: "accounts", accountId } })
            }
          />
        ) : null}
        {infrastructureOpen ? (
          <PluginInstallDrawer
            key={`${pluginId}:${search.serverId ?? ""}:${search.instanceId ?? ""}:${search.tab ?? ""}:${search.section ?? ""}`}
            pluginId={pluginId}
            serverId={search.serverId}
            instanceId={search.instanceId}
            initialSection={
              pluginId === "iquops-deploy" && search.section === "jenkins-access"
                ? "jenkins-access"
                : gatewayStatus
                  ? "status"
                  : search.tab === "cluster"
                    ? "driver"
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
