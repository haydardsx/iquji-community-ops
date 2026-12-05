import { IqujiButton, IqujiEmptyState, IqujiLoadingState } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useState } from "react";
import type { ProjectWorkspace } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ApplicationAssetDetail } from "./ApplicationAssetDetail";
import type { ApplicationTab } from "./ApplicationDetail";
import { AssetFactsCard, AssetOverviewSection } from "./AssetOverviewSection";
import { assetDate } from "./asset-display";
import { ProjectDialog } from "./ProjectDialog";
import { ProjectGeneralTab } from "./ProjectGeneralTab";
import "./asset-overview.css";

export function ProjectDetail({
  workspace,
  loading,
  error,
  onChanged,
  applicationId,
  onSelectApplication,
  search,
  onSearchChange,
}: {
  workspace?: ProjectWorkspace;
  loading: boolean;
  error: unknown;
  onChanged: () => void;
  applicationId?: string;
  onSelectApplication: (id?: string) => void;
  applicationTab: ApplicationTab;
  onApplicationTabChange: (tab: ApplicationTab) => void;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  if (loading) return <IqujiLoadingState label={t("projects.loading")} />;
  if (error)
    return (
      <RequestErrorNotice title={t("projects.workspaceLoadError")} message={errorMessage(error)} />
    );
  if (!workspace?.project)
    return (
      <IqujiEmptyState
        title={t("projects.emptySelectionTitle")}
        body={t("projects.emptySelectionBody")}
      />
    );
  const application = workspace.applications.find((item) => item.id === applicationId);

  if (application) {
    return (
      <ApplicationAssetDetail
        key={application.id}
        application={application}
        projectName={workspace.project.name}
        onChanged={onChanged}
        onDeleted={() => onSelectApplication(undefined)}
      />
    );
  }

  if (applicationId)
    return (
      <IqujiEmptyState
        title={t("assetOverview.applicationUnavailable")}
        body={t("assetOverview.applicationUnavailableBody")}
      />
    );
  const project = workspace.project;
  return (
    <div className="ops-asset-overview">
      <header className="ops-asset-overview__header" data-ops-guide-object={project.id}>
        <div className="ops-asset-overview__heading">
          <span className="ops-asset-overview__eyebrow">{t("assetOverview.project")}</span>
          <h1>{project.name}</h1>
          <p>{project.description || t("assetOverview.noDescription")}</p>
        </div>
        <IqujiButton
          variant="secondary"
          iconStart={<IqujiIcon decorative name="pencil" size={16} />}
          data-ops-guide-open="project.edit"
          onClick={() => setEditing(true)}
        >
          {t("assetOverview.edit")}
        </IqujiButton>
      </header>
      <AssetOverviewSection title={t("assetOverview.details")}>
        <AssetFactsCard>
          <div>
            <dt>{t("assetOverview.applications")}</dt>
            <dd>{workspace.applications.length}</dd>
          </div>
          <div>
            <dt>{t("assetOverview.deployments")}</dt>
            <dd>
              {workspace.applications.reduce(
                (total, item) => total + (item.deployments?.length ?? 0),
                0,
              )}
            </dd>
          </div>
          <div>
            <dt>{t("assetOverview.createdAt")}</dt>
            <dd>{assetDate(project.createdAt, locale)}</dd>
          </div>
          <div>
            <dt>{t("assetOverview.updatedAt")}</dt>
            <dd>{assetDate(project.updatedAt, locale)}</dd>
          </div>
        </AssetFactsCard>
      </AssetOverviewSection>
      <AssetOverviewSection title={t("apps.title")} count={workspace.applications.length}>
        <ProjectGeneralTab
          workspace={workspace}
          onSelectApplication={onSelectApplication}
          search={search}
          onSearchChange={onSearchChange}
        />
      </AssetOverviewSection>
      <ProjectDialog
        open={editing}
        project={project}
        onOpenChange={setEditing}
        onSaved={onChanged}
      />
    </div>
  );
}
