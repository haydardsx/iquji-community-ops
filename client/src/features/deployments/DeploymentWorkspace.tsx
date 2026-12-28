import { IqujiEmptyState, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Deployment } from "@/contracts/deployments";
import { PluginProjectResources } from "@/features/plugins/PluginProjectResources";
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
  pluginId,
  projectId,
  applicationId,
  deploymentId,
  serviceSlotKey,
  deploymentPanel,
  tab,
  section,
}: {
  pluginId: string;
  projectId?: string;
  applicationId?: string;
  deploymentId?: string;
  serviceSlotKey?: string;
  deploymentPanel?: string;
  serverId?: string;
  instanceId?: string;
  tab?: string;
  section?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [creating, setCreating] = useState("");
  const [requestedAction, setRequestedAction] = useState<{
    deploymentId: string;
    kind: "rename" | "delete";
  }>();
  const [actionsDisabled, setActionsDisabled] = useState(false);
  const detailTab: ApplicationTab =
    (["source", "config", "logs"] as const).find((value) => value === section) ?? "source";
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
        pluginId,
        projectId,
        applicationId: app,
        deploymentId: deployment,
        serviceSlotKey: undefined,
        routeId: undefined,
        tab: "deployments",
        section: detailTab,
        deploymentPanel: undefined,
      }),
    });
  const refresh = async () => {
    await Promise.all(
      [
        deploymentQueryKey,
        ["deployment-workspace"],
        ["deployment-eligibility"],
        ["project-workspace"],
        ["project-applications"],
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  };
  useAutomationOpener("deployment.create", () => setCreating(appId ?? ""), Boolean(appId));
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
      <PluginProjectResources
        pluginId={pluginId}
        applicationId={appId}
        deploymentId={selected?.id ?? deploymentId}
        actionsDisabled={actionsDisabled}
        onCreate={setCreating}
        onRenameDeployment={(deployment: Deployment) => {
          setRequestedAction({ deploymentId: deployment.id, kind: "rename" });
          choose(deployment.applicationId, deployment.id);
        }}
        onDeleteDeployment={(deployment: Deployment) => {
          setRequestedAction({ deploymentId: deployment.id, kind: "delete" });
          choose(deployment.applicationId, deployment.id);
        }}
        onSelect={(target) =>
          void navigate({
            to: "/plugins",
            search: { pluginId, tab: "deployments", ...target },
          })
        }
      />
      {!projectId || (!applicationId && !deploymentId) ? (
        <IqujiEmptyState
          title={t("pluginProject.chooseDeployment")}
          body={t("pluginProject.createOrChoose")}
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
              key={`${application.id}:details`}
              application={application}
              applicationContextId={appId}
              applicationName={asset?.name}
              deploymentPanel={deploymentPanel}
              selectedServiceSlotKey={serviceSlotKey}
              requestedAction={
                requestedAction?.deploymentId === application.id ? requestedAction.kind : undefined
              }
              onRequestedActionHandled={() => setRequestedAction(undefined)}
              onEditAvailabilityChange={setActionsDisabled}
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
                    deploymentPanel: undefined,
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
      {creating && (
        <DeploymentDialog
          open
          applicationId={creating}
          onOpenChange={(open) => {
            if (!open) setCreating("");
          }}
          onSaved={(created) => {
            refresh();
            void navigate({
              to: "/plugins",
              search: {
                pluginId,
                tab: "deployments",
                projectId: created.projectId,
                applicationId: creating,
                deploymentId: created.id,
                section: "source",
              },
            });
          }}
        />
      )}
    </div>
  );
}
