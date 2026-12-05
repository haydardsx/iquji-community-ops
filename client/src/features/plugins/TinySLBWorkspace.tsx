import { IqujiLoadingState, IqujiTabs } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { fetchDeployments } from "@/features/deployments/api";
import { fetchProjectApplications } from "@/features/projects/api";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances } from "./api";
import "./plugin-project-navigation.css";
import { TinySLBApplications } from "./TinySLBApplications";
import { TinySLBRedirects } from "./TinySLBManagedAccess";
import "./tinyslb-workspace.css";

type Props = {
  tab?: string;
  section?: string;
  applicationId?: string;
  deploymentId?: string;
  routeId?: string;
  projectId?: string;
  domainId?: string;
  serverId?: string;
  instanceId?: string;
};

/** 业务页签只改变当前视图，保留对象与日志定位，并退出旧的基础设施抽屉。 */
export function gatewaySectionSearch(previous: Record<string, unknown>, section: string) {
  return {
    ...previous,
    pluginId: "iquops-tinyslb",
    tab: "access",
    section,
    drawer: undefined,
  };
}

/** 网关插件工作区：将已选应用上下文标题置于顶部分段标签之上，统一切换各入口能力。 */
export function TinySLBWorkspace({
  section: requestedSection = "applications",
  applicationId,
  deploymentId,
  routeId,
  projectId,
  domainId,
}: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: ["plugins", "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const deployments = useQuery({
    queryKey: ["deployments", projectId],
    queryFn: () => fetchDeployments({ projectId }),
    enabled: Boolean(projectId),
  });
  const applications = useQuery({
    queryKey: ["project-applications", projectId],
    queryFn: () => fetchProjectApplications(projectId ?? ""),
    enabled: Boolean(projectId),
  });
  const all = servers.data?.items ?? [];
  const gateways = all.filter((server) =>
    (instances.data?.items ?? []).some(
      (instance) =>
        instance.pluginId === "iquops-tinyslb" &&
        instance.serverId === server.id &&
        instance.status === "running",
    ),
  );
  const deploymentItems = deployments.data?.items ?? [];
  const exactDeployment = deploymentId
    ? deploymentItems.find((item) => item.id === deploymentId)
    : undefined;
  const assetId = applicationId ?? exactDeployment?.applicationId;
  const asset = applications.data?.items.find((item) => item.id === assetId);
  const matching = deploymentItems.filter((item) => asset && item.applicationId === asset.id);
  const selected =
    matching.find((item) => item.id === deploymentId) ??
    (!deploymentId && matching.length === 1 ? matching[0] : undefined);
  const section = ["redirects"].includes(requestedSection) ? requestedSection : "applications";

  if (servers.isPending || instances.isPending) {
    return <IqujiLoadingState label={t("common.loading")} />;
  }

  return (
    <div className="ops-slb-workspace">
      {asset ? (
        <header className="ops-plugin-application-context" data-ops-guide-application={asset.id}>
          <div>
            <h2>{selected?.name ?? asset.name}</h2>
            <p>{t("pluginProject.gatewayHint")}</p>
          </div>
        </header>
      ) : null}
      {servers.error || instances.error ? (
        <RequestErrorNotice
          title={t("slb.loadFailed")}
          message={errorMessage(servers.error ?? instances.error, t)}
        />
      ) : null}
      <div data-ops-guide-tab={section}>
        <IqujiTabs
          label={t("slb.title")}
          value={section}
          onChange={(value) =>
            void navigate({
              to: "/plugins",
              search: (previous: Record<string, unknown>) => gatewaySectionSearch(previous, value),
            })
          }
          tabs={[
            { value: "applications", label: t("slb.applications") },
            { value: "redirects", label: t("slb.redirects") },
          ]}
        />
      </div>
      {section === "applications" ? (
        <TinySLBApplications
          applicationId={applicationId}
          asset={asset}
          contextError={deployments.error ?? applications.error}
          contextLoading={deployments.isPending || applications.isPending}
          deploymentId={deploymentId}
          routeId={routeId}
          gateways={gateways}
          instances={instances.data?.items ?? []}
          matching={matching}
          onRefreshDeployments={() => void deployments.refetch()}
          projectId={projectId}
          selected={selected}
        />
      ) : (
        <TinySLBRedirects gateways={gateways} domainId={domainId} />
      )}
    </div>
  );
}
