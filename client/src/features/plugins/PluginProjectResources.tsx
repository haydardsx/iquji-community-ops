import {
  IqujiButton,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Deployment } from "@/contracts/deployments";
import { fetchDeployments, fetchWorkspace } from "@/features/deployments/api";
import { fetchProjects } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import {
  PluginDeploymentResources,
  type PluginProjectSelection,
  pluginDeploymentEntries,
} from "./PluginDeploymentResources";
import { PluginActionSlot, PluginResourceSlot } from "./PluginWorkspaceSlots";
import {
  type DiscoverySelection,
  ServerDeploymentMenu,
  ServerDeploymentPanel,
  useDiscoveredDeployments,
} from "./ServerDeploymentMenu";
import "./plugin-project-navigation.css";

export function PluginProjectResources({
  pluginId,
  onCreate,
  applicationId,
  deploymentId,
  onSelect,
  onRenameDeployment,
  onDeleteDeployment,
  actionsDisabled = false,
}: {
  pluginId: string;
  onCreate?: (applicationId: string) => void;
  applicationId?: string;
  deploymentId?: string;
  onSelect: (target: PluginProjectSelection) => void;
  onRenameDeployment?: (deployment: Deployment) => void;
  onDeleteDeployment?: (deployment: Deployment) => void;
  actionsDisabled?: boolean;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const projects = useQuery({ queryKey: ["projects"], queryFn: fetchProjects });
  const deployments = useQuery({
    queryKey: ["deployments"],
    queryFn: () => fetchDeployments(),
    refetchInterval: 5000,
  });
  const applications = useQueries({
    queries: (projects.data?.items ?? []).map((project) => ({
      queryKey: ["project-workspace", project.id],
      queryFn: () => fetchWorkspace(project.id),
      refetchInterval: 5000,
    })),
  });
  const query = search.trim().toLowerCase();
  const [discovery, setDiscovery] = useState<DiscoverySelection>();
  const { targets, items, ownership } = useDiscoveredDeployments(
    pluginId,
    deployments.isSuccess ? deployments.data.items : undefined,
    projects.isSuccess && applications.every((result) => result.isSuccess)
      ? applications.flatMap((result) => result.data ?? [])
      : undefined,
    query,
  );
  const rows = (projects.data?.items ?? []).flatMap((project, index) => {
    const result = applications[index];
    const projectMatches = `${project.name} ${project.description ?? ""}`
      .toLowerCase()
      .includes(query);
    const children = (result.data?.applications ?? []).flatMap((app) => {
      const appMatches =
        projectMatches || `${app.name} ${app.description ?? ""}`.toLowerCase().includes(query);
      const releases = (deployments.data?.items ?? [])
        .filter((item) => item.projectId === project.id && item.applicationId === app.id)
        .flatMap((deployment) => {
          const deploymentMatches = appMatches || deployment.name.toLowerCase().includes(query);
          const entries = pluginDeploymentEntries(deployment, result.data).filter(
            (entry) =>
              deploymentMatches || `${entry.label} ${entry.detail}`.toLowerCase().includes(query),
          );
          return deploymentMatches || entries.length ? [{ deployment, entries }] : [];
        });
      return appMatches || releases.length ? [{ app, releases }] : [];
    });
    return !query || projectMatches || children.length ? [{ project, result, children }] : [];
  });
  const [foldedResults, setFoldedResults] = useState<Set<string>>(() => new Set());
  const folded = query ? foldedResults : collapsed;
  const toggle = (id: string) =>
    (query ? setFoldedResults : setCollapsed)((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <>
      <ServerDeploymentPanel
        pluginId={pluginId}
        targets={targets}
        ownership={ownership}
        selection={discovery}
        select={setDiscovery}
      />
      <PluginActionSlot>
        <ServerDeploymentMenu targets={targets} select={setDiscovery} />
      </PluginActionSlot>
      <PluginResourceSlot>
        <ScopeMasterPanel
          title={t("projects.title")}
          count={rows.length}
          search={
            <IqujiInput
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setFoldedResults(new Set());
              }}
              placeholder={t("pluginProject.search")}
              aria-label={t("pluginProject.search")}
            />
          }
        >
          {projects.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
          {projects.error ? (
            <RequestErrorNotice
              title={t("projects.loadError")}
              message={errorMessage(projects.error, t)}
            />
          ) : null}
          {deployments.error ? (
            <>
              <RequestErrorNotice
                title={t("pluginWorkspace.loadFailed")}
                message={errorMessage(deployments.error, t)}
              />
              <IqujiButton variant="ghost" onClick={() => void deployments.refetch()}>
                {t("common.retry")}
              </IqujiButton>
            </>
          ) : null}
          {!projects.isPending && !projects.error && !rows.length && !items.length ? (
            <IqujiEmptyState
              title={t(query ? "projects.emptySearchTitle" : "projects.emptyTitle")}
              body={t(query ? "projects.emptySearchBody" : "pluginProject.emptyProjects")}
            />
          ) : null}
          <div className="ops-plugin-project-tree">
            {items.length > 0 && (
              <section className="ops-plugin-project-branch">
                <div className="ops-plugin-project-row">
                  <BranchToggle
                    name={t("pluginProject.discovered")}
                    id="ops-discovered-deployments"
                    count={items.length}
                    expanded={!folded.has("discovery:servers")}
                    onClick={() => toggle("discovery:servers")}
                  />
                </div>
                {!folded.has("discovery:servers") && (
                  <div id="ops-discovered-deployments" className="ops-plugin-project-children">
                    {items.map(({ serverId, deploymentId, name, detail }) => (
                      <IqujiButton
                        key={deploymentId}
                        variant="ghost"
                        className="ops-plugin-resource-row ops-discovered-deployment"
                        onClick={() => setDiscovery({ serverId, deploymentId })}
                      >
                        <IqujiIcon decorative name="boxes" size={16} />
                        <span className="ops-plugin-resource-copy">
                          <span title={name}>{name}</span>
                          <small title={detail}>{detail}</small>
                        </span>
                      </IqujiButton>
                    ))}
                  </div>
                )}
              </section>
            )}
            {rows.map(({ project, result, children }) => {
              const expanded = !folded.has(project.id);
              return (
                <section key={project.id} className="ops-plugin-project-branch">
                  <div className="ops-plugin-project-row">
                    <BranchToggle
                      name={project.name}
                      id={`plugin-project-${project.id}`}
                      expanded={expanded}
                      count={
                        result.data?.applications.length ?? project.applicationIds?.length ?? 0
                      }
                      onClick={() => toggle(project.id)}
                    />
                    <OperationActivityDot scope={{ projectId: project.id, pluginId }} interactive />
                  </div>
                  {expanded ? (
                    <div
                      id={`plugin-project-${project.id}`}
                      className="ops-plugin-project-children"
                    >
                      {result.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
                      {result.error ? (
                        <>
                          <RequestErrorNotice
                            title={t("pluginWorkspace.loadFailed")}
                            message={errorMessage(result.error, t)}
                          />
                          <IqujiButton variant="ghost" onClick={() => void result.refetch()}>
                            {t("common.retry")}
                          </IqujiButton>
                        </>
                      ) : null}
                      {children.map(({ app, releases }) => (
                        <div key={app.id} className="ops-plugin-application-branch">
                          <div className="ops-plugin-project-row">
                            <BranchToggle
                              name={app.name}
                              id={`plugin-application-${app.id}`}
                              expanded={!folded.has(app.id)}
                              onClick={() => toggle(app.id)}
                            />
                            {onCreate && (
                              <IqujiIconButton
                                compact
                                variant="ghost"
                                label={t("pluginProject.addDeployment", { name: app.name })}
                                data-ops-guide-open={
                                  app.id === applicationId ? "deployment.create" : undefined
                                }
                                icon={<IqujiIcon decorative name="plus" size={14} />}
                                onClick={() => onCreate(app.id)}
                              />
                            )}
                            <OperationActivityDot
                              scope={{ assetApplicationId: app.id, pluginId }}
                              interactive
                            />
                          </div>
                          {!folded.has(app.id) ? (
                            <div
                              id={`plugin-application-${app.id}`}
                              className="ops-plugin-deployment-children"
                            >
                              {releases.map(({ deployment }) => (
                                <PluginDeploymentResources
                                  key={deployment.id}
                                  pluginId={pluginId}
                                  deployment={deployment}
                                  selectedDeploymentId={deploymentId}
                                  onSelect={onSelect}
                                  onRename={onRenameDeployment}
                                  onDelete={onDeleteDeployment}
                                  actionsDisabled={actionsDisabled}
                                />
                              ))}
                              {!deployments.isPending && !deployments.error && !releases.length ? (
                                <p className="ops-plugin-project-empty">{t("deployments.empty")}</p>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ))}
                      {!result.isPending && !result.error && !children.length ? (
                        <p className="ops-plugin-project-empty">
                          {t("pluginProject.emptyApplications")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        </ScopeMasterPanel>
      </PluginResourceSlot>
    </>
  );
}

function BranchToggle({
  name,
  id,
  expanded,
  count,
  onClick,
}: {
  name: string;
  id: string;
  expanded: boolean;
  count?: number;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <IqujiButton
      variant="ghost"
      className="ops-plugin-project-toggle"
      aria-label={t(expanded ? "pluginProject.collapse" : "pluginProject.expand", { name })}
      aria-expanded={expanded}
      aria-controls={expanded ? id : undefined}
      onClick={onClick}
    >
      <IqujiIcon decorative name={expanded ? "chevron-down" : "chevron-right"} size={14} />
      <IqujiIcon decorative name={count === undefined ? "boxes" : "folder"} size={16} />
      <span title={name}>{name}</span>
      {count !== undefined && <small>{count}</small>}
    </IqujiButton>
  );
}
