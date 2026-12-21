import { IqujiBadge, IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Deployment } from "@/contracts/deployments";
import type { Application } from "@/contracts/types";
import { fetchDeployments } from "@/features/deployments/api";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import { ApplicationDialog } from "./ApplicationDialog";
import {
  AssetFactsCard,
  AssetOverviewSection,
  AssetOverviewTableSlot,
} from "./AssetOverviewSection";
import { deleteApplication } from "./api";
import { assetDate, assetDeploymentSource, assetDeploymentStatus } from "./asset-display";
import "./asset-overview.css";

export function ApplicationAssetDetail({
  application,
  projectName,
  onChanged,
  onDeleted,
}: {
  application: Application;
  projectName: string;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { t, locale } = useI18n();
  useAutomationScope("application-asset", application.id, "applications");
  const navigate = useNavigate();
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  useAutomationOpener("application.edit", () => setEdit(true));
  const deployments = useQuery({
    queryKey: ["deployments", "asset", application.id],
    queryFn: () => fetchDeployments({ applicationId: application.id }),
  });
  const mutation = useMutation({
    mutationFn: () => deleteApplication(application.id),
    onSuccess: () => {
      setRemove(false);
      onDeleted();
      onChanged();
    },
  });
  useOperationError(mutation.error ?? deployments.error, t("common.opFailed"));
  const open = (deploymentId: string) =>
    void navigate({
      to: "/plugins",
      search: {
        pluginId: "iquops-deploy",
        projectId: application.projectId,
        applicationId: application.id,
        deploymentId,
      },
    });
  const rows = deployments.data?.items ?? [];
  const columns: IqujiDataTableColumn<Deployment>[] = [
    {
      accessorKey: "name",
      header: t("deployments.name"),
      cell: ({ row }) => <strong>{row.original.name}</strong>,
    },
    {
      id: "status",
      header: t("domains.colStatus"),
      cell: ({ row }) => {
        const status = assetDeploymentStatus(row.original.status);
        return <IqujiBadge tone={status.tone}>{t(status.label)}</IqujiBadge>;
      },
    },
    {
      id: "source",
      header: t("assetOverview.source"),
      cell: ({ row }) => t(assetDeploymentSource(row.original.sourceKind)),
    },
    {
      id: "updated",
      header: t("assetOverview.updatedAt"),
      cell: ({ row }) => assetDate(row.original.updatedAt, locale),
    },
    {
      id: "action",
      header: "",
      cell: ({ row }) => (
        <div className="ops-asset-table-action" data-no-row-click>
          <IqujiIconButton
            compact
            variant="ghost"
            label={t("assetOverview.viewDeployment")}
            icon={<IqujiIcon decorative name="arrow-right" size={16} />}
            onClick={() => open(row.original.id)}
          />
        </div>
      ),
    },
  ];
  return (
    <section className="ops-asset-overview" data-ops-guide-object={application.id}>
      <header className="ops-asset-overview__header">
        <div className="ops-asset-overview__heading">
          <span className="ops-asset-overview__eyebrow">
            {projectName} / {t("assetOverview.application")}
          </span>
          <h1>{application.name}</h1>
          <p>{application.description || t("assetOverview.noDescription")}</p>
        </div>
        <div className="ops-asset-overview__actions">
          <IqujiButton
            variant="secondary"
            data-ops-guide-open="application.edit"
            iconStart={<IqujiIcon decorative name="pencil" size={16} />}
            onClick={() => setEdit(true)}
          >
            {t("assetOverview.edit")}
          </IqujiButton>
          <IqujiIconButton
            variant="ghost"
            label={t("common.delete")}
            icon={<IqujiIcon decorative name="trash" size={16} />}
            onClick={() => setRemove(true)}
          />
        </div>
      </header>
      <AssetOverviewSection title={t("assetOverview.details")}>
        <AssetFactsCard>
          <div>
            <dt>{t("projects.dialogAppName")}</dt>
            <dd>{application.name}</dd>
          </div>
          <div>
            <dt>{t("assetOverview.belongsTo")}</dt>
            <dd>{projectName}</dd>
          </div>
          <div>
            <dt>{t("assetOverview.createdAt")}</dt>
            <dd>{assetDate(application.createdAt, locale)}</dd>
          </div>
          <div>
            <dt>{t("assetOverview.updatedAt")}</dt>
            <dd>{assetDate(application.updatedAt, locale)}</dd>
          </div>
          <div className="ops-asset-facts__wide">
            <dt>{t("common.description")}</dt>
            <dd className="ops-asset-description">
              {application.description || t("assetOverview.noDescription")}
            </dd>
          </div>
        </AssetFactsCard>
      </AssetOverviewSection>
      <AssetOverviewSection
        title={t("assetOverview.deploymentSummary")}
        count={rows.length}
        description={t("assetOverview.deploymentSummaryHint")}
      >
        <AssetOverviewTableSlot
          loading={deployments.isPending}
          loadingLabel={t("common.loading")}
          empty={rows.length === 0}
          emptyTitle={t("assetOverview.noDeployments")}
          emptyBody={t("assetOverview.noDeploymentsHint")}
        >
          <IqujiDataTable
            columns={columns}
            data={rows}
            busy={deployments.isPending}
            label={t("assetOverview.deploymentSummary")}
            rowKey={(row) => row.id}
            onRowClick={(row) => open(row.id)}
          />
        </AssetOverviewTableSlot>
      </AssetOverviewSection>
      <ApplicationDialog
        application={application}
        projectId={application.projectId}
        open={edit}
        onOpenChange={setEdit}
        onSaved={onChanged}
      />
      <IqujiConfirmDialog
        open={remove}
        onOpenChange={setRemove}
        title={t("apps.deleteTitle")}
        description={t("deployments.deleteAsset")}
        closeLabel={t("common.close")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("common.delete")}
        confirmLoading={mutation.isPending}
        onConfirm={() => mutation.mutate()}
      />
    </section>
  );
}
