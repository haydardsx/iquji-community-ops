import { IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Application } from "@/contracts/types";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import { ApplicationDialog } from "./ApplicationDialog";
import { AssetFactsCard, AssetOverviewSection } from "./AssetOverviewSection";
import { deleteApplication } from "./api";
import { assetDate } from "./asset-display";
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
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  useAutomationOpener("application.edit", () => setEdit(true));
  const mutation = useMutation({
    mutationFn: () => deleteApplication(application.id),
    onSuccess: () => {
      setRemove(false);
      onDeleted();
      onChanged();
    },
  });
  useOperationError(mutation.error, t("common.opFailed"));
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
            <dt>{t("assetOverview.applicationId")}</dt>
            <dd>
              <RecordSnippet
                inline
                alwaysCopy
                label={t("assetOverview.applicationId")}
                value={application.id}
              />
            </dd>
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
        </AssetFactsCard>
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
        title={t("assetOverview.deleteTitle")}
        description={t("assetOverview.deleteAsset")}
        closeLabel={t("common.close")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("common.delete")}
        confirmLoading={mutation.isPending}
        onConfirm={() => mutation.mutate()}
      />
    </section>
  );
}
