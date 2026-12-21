import {
  IqujiEmptyState,
  IqujiIconButton,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { PluginActionSlot } from "@/features/plugins/PluginWorkspaceSlots";
import { ApplicationDetail, type ApplicationTab } from "@/features/projects/ApplicationDetail";
import { fetchProjectApplications } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { deploymentQueryKey, fetchDeployments, fetchDeploymentWorkspace } from "./api";
import { DeploymentDialog } from "./DeploymentDialog";
import "@/features/plugins/plugin-project-navigation.css";

export function DeploymentWorkspace({
  projectId,
  applicationId,
  deploymentId,
  serviceSlotKey,
  tab,
  section,
}: {
  projectId?: string;
  applicationId?: string;
  deploymentId?: string;
  serviceSlotKey?: string;
  serverId?: string;
  instanceId?: string;
  tab?: string;
  section?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [creating, setCreating] = useState(false);
  const detailTab: ApplicationTab =
    (["source", "runtime", "container", "variables", "logs"] as const).find(
      (value) => value === section,
    ) ?? "source";
  const applications = useQuery({
    queryKey: ["project-applications", projectId],
    queryFn: () => fetchProjectApplications(projectId ?? ""),
    enabled: Boolean(projectId),
  });
  const deployments = useQuery({
    queryKey: [...deploymentQueryKey, projectId],
    queryFn: () => fetchDeployments({ projectId }),
    enabled: Boolean(projectId),
  });
  const items = deployments.data?.items ?? [];
  const exactDeployment = deploymentId ? items.find((item) => item.id === deploymentId) : undefined;
  const requestedApp = applicationId ?? exactDeployment?.applicationId;
  const asset = applications.data?.items.find((item) => item.id === requestedApp);
  const appId = asset?.id;
  const matching = items.filter((item) => appId && item.applicationId === appId);
  const selected =
    matching.find((item) => item.id === deploymentId) ??
    (!deploymentId && matching.length === 1 ? matching[0] : undefined);
  const workspace = useQuery({
    queryKey: ["deployment-workspace", selected?.id],
    queryFn: () => fetchDeploymentWorkspace(selected?.id ?? ""),
    enabled: Boolean(selected && appId),
  });
  const choose = (app?: string, deployment?: string) =>
    void navigate({
      to: "/plugins",
      search: (old) => ({
        ...old,
        pluginId: "iquops-deploy",
        projectId,
        applicationId: app,
        deploymentId: deployment,
        serviceSlotKey: undefined,
        routeId: undefined,
        tab: "deployments",
        section: detailTab,
      }),
    });
  const refresh = () => {
    for (const key of [
      deploymentQueryKey,
      ["deployment-workspace"],
      ["project-workspace"],
      ["project-applications"],
    ])
      void client.invalidateQueries({ queryKey: key });
  };
  useAutomationOpener("deployment.create", () => setCreating(true), Boolean(appId));
  const application =
    appId && workspace.data?.applications.find((item) => item.id === selected?.id);
  useAutomationScope(
    "deployment-workspace",
    selected?.id ?? appId ?? "",
    tab ?? "deployments",
    undefined,
    undefined,
    {
      applicationId: appId ?? "",
      projectId: projectId ?? "",
      section: detailTab,
      ready: !applications.isPending && !deployments.isPending && !workspace.isFetching,
    },
  );
  return (
    <div className="ops-stack">
      <PluginActionSlot>
        <IqujiIconButton
          compact
          variant="ghost"
          icon={<IqujiIcon decorative name="plus" />}
          label={t("deployments.create")}
          data-ops-guide-open="deployment.create"
          disabled={!appId}
          onClick={() => setCreating(true)}
        />
      </PluginActionSlot>
      {!projectId || (!applicationId && !deploymentId) ? (
        <IqujiEmptyState
          title={t("pluginProject.chooseApplication")}
          body={t("pluginProject.chooseApplicationHint")}
        />
      ) : (
        <>
          {asset && !(application && workspace.data) ? (
            <header className="ops-plugin-application-context" data-ops-guide-application={appId}>
              <div>
                <h2>{selected?.name ?? asset.name}</h2>
                <p>{t("pluginProject.deploymentHint")}</p>
              </div>
            </header>
          ) : null}
          {applications.error || deployments.error || workspace.error ? (
            <RequestErrorNotice
              title={t("common.opFailed")}
              message={errorMessage(applications.error ?? deployments.error ?? workspace.error, t)}
            />
          ) : null}
          {applications.isPending ||
          deployments.isPending ||
          (workspace.isFetching && !workspace.data) ? (
            <IqujiLoadingState label={t("common.loading")} />
          ) : null}
          {application && workspace.data ? (
            <ApplicationDetail
              key={application.id}
              application={application}
              applicationContextId={appId}
              selectedServiceSlotKey={serviceSlotKey}
              subtitle={t("pluginProject.deploymentHint")}
              workspace={workspace.data}
              onChanged={refresh}
              onClose={() => choose(appId)}
              onDeleted={() => {
                choose(appId);
                refresh();
              }}
              tab={detailTab}
              onTabChange={(value) =>
                void navigate({
                  to: "/plugins",
                  search: (old) => ({
                    ...old,
                    section: value,
                  }),
                })
              }
            />
          ) : (
            !applications.isPending &&
            !deployments.isPending &&
            !workspace.isFetching && (
              <IqujiEmptyState
                title={t(
                  (applicationId && !appId) || (deploymentId && !selected)
                    ? "deployments.unavailable"
                    : matching.length
                      ? "pluginProject.chooseDeployment"
                      : "deployments.empty",
                )}
                body={t(
                  (applicationId && !appId) || (deploymentId && !selected)
                    ? "pluginProject.unavailableHint"
                    : matching.length
                      ? "pluginProject.chooseDeploymentHint"
                      : "pluginProject.deploymentHint",
                )}
              />
            )
          )}
        </>
      )}
      {appId && (
        <DeploymentDialog
          open={creating}
          applicationId={appId}
          onOpenChange={setCreating}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
