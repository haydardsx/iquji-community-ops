import {
  IqujiButton,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchDeployments } from "@/features/deployments/api";
import { fetchProjects, fetchWorkspace } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import {
  PluginDeploymentResources,
  type PluginProjectSelection,
  pluginDeploymentEntries,
} from "./PluginDeploymentResources";
import "./plugin-project-navigation.css";

export function PluginProjectResources({
  pluginId,
  projectId,
  applicationId,
  deploymentId,
  routeId,
  serviceSlotKey,
  onSelect,
}: {
  pluginId: string;
  projectId?: string;
  applicationId?: string;
  deploymentId?: string;
  routeId?: string;
  serviceSlotKey?: string;
  onSelect: (target: PluginProjectSelection) => void;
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
          const entries = pluginDeploymentEntries(
            pluginId,
            deployment,
            result.data,
            t("projects.routesNoDomain"),
          ).filter(
            (entry) =>
              deploymentMatches || `${entry.label} ${entry.detail}`.toLowerCase().includes(query),
          );
          return deploymentMatches || entries.length ? [{ deployment, entries }] : [];
        });
      return appMatches || releases.length ? [{ app, releases }] : [];
    });
    return !query || projectMatches || children.length ? [{ project, result, children }] : [];
  });
  const toggle = (id: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <ScopeMasterPanel
      title={t("projects.title")}
      count={rows.length}
      search={
        <IqujiInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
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
      {!projects.isPending && !projects.error && !rows.length ? (
        <IqujiEmptyState
          title={t(query ? "projects.emptySearchTitle" : "projects.emptyTitle")}
          body={t(query ? "projects.emptySearchBody" : "pluginProject.emptyProjects")}
        />
      ) : null}
      <div className="ops-plugin-project-tree">
        {rows.map(({ project, result, children }) => {
          const expanded = Boolean(query) || !collapsed.has(project.id);
          const selectedProject = project.id === projectId;
          return (
            <section key={project.id} className="ops-plugin-project-branch">
              <div
                className="ops-plugin-project-row"
                data-active={(selectedProject && !applicationId) || undefined}
              >
                <IqujiIconButton
                  compact
                  variant="ghost"
                  className="ops-plugin-project-toggle"
                  label={t(expanded ? "pluginProject.collapse" : "pluginProject.expand", {
                    name: project.name,
                  })}
                  icon={
                    <IqujiIcon
                      decorative
                      name={expanded ? "chevron-down" : "chevron-right"}
                      size={14}
                    />
                  }
                  aria-expanded={expanded}
                  aria-controls={`plugin-project-${project.id}`}
                  onClick={() => toggle(project.id)}
                />
                <IqujiButton
                  variant="ghost"
                  className="ops-plugin-project-label"
                  data-ops-guide-object={project.id}
                  onClick={() => {
                    setCollapsed((previous) => {
                      const next = new Set(previous);
                      next.delete(project.id);
                      return next;
                    });
                    onSelect({ projectId: project.id });
                  }}
                >
                  <IqujiIcon decorative name="folder" size={17} />
                  <span title={project.name}>{project.name}</span>
                  <small>
                    {result.data?.applications.length ?? project.applicationIds?.length ?? 0}
                  </small>
                </IqujiButton>
                <OperationActivityDot scope={{ projectId: project.id, pluginId }} interactive />
              </div>
              {expanded ? (
                <div id={`plugin-project-${project.id}`} className="ops-plugin-project-children">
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
                      <div
                        className="ops-plugin-project-row"
                        data-active={
                          (selectedProject &&
                            applicationId === app.id &&
                            !routeId &&
                            !serviceSlotKey) ||
                          undefined
                        }
                      >
                        <IqujiIconButton
                          compact
                          variant="ghost"
                          className="ops-plugin-project-toggle"
                          label={t(
                            collapsed.has(app.id)
                              ? "pluginProject.expand"
                              : "pluginProject.collapse",
                            { name: app.name },
                          )}
                          icon={
                            <IqujiIcon
                              decorative
                              name={
                                !query && collapsed.has(app.id) ? "chevron-right" : "chevron-down"
                              }
                              size={14}
                            />
                          }
                          aria-expanded={Boolean(query) || !collapsed.has(app.id)}
                          aria-controls={`plugin-application-${app.id}`}
                          onClick={() => toggle(app.id)}
                        />
                        <IqujiButton
                          variant="ghost"
                          className="ops-plugin-application-row"
                          aria-current={
                            selectedProject &&
                            applicationId === app.id &&
                            !routeId &&
                            !serviceSlotKey
                              ? "page"
                              : undefined
                          }
                          data-ops-guide-object={app.id}
                          onClick={() => {
                            setCollapsed((previous) => {
                              const next = new Set(previous);
                              next.delete(app.id);
                              return next;
                            });
                            onSelect({
                              projectId: project.id,
                              applicationId: app.id,
                              deploymentId:
                                releases.length === 1 ? releases[0].deployment.id : undefined,
                            });
                          }}
                        >
                          <IqujiIcon decorative name="boxes" size={17} />
                          <span title={app.name}>{app.name}</span>
                        </IqujiButton>
                        <OperationActivityDot
                          scope={{ assetApplicationId: app.id, pluginId }}
                          interactive
                        />
                      </div>
                      {query || !collapsed.has(app.id) ? (
                        <div
                          id={`plugin-application-${app.id}`}
                          className="ops-plugin-deployment-children"
                        >
                          {releases.map(({ deployment, entries }) => (
                            <PluginDeploymentResources
                              key={deployment.id}
                              pluginId={pluginId}
                              deployment={deployment}
                              entries={entries}
                              showDeployment={releases.length > 1}
                              selectedDeploymentId={deploymentId}
                              routeId={routeId}
                              serviceSlotKey={serviceSlotKey}
                              onSelect={onSelect}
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
  );
}
