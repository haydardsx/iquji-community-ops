import { IqujiButton, IqujiField, IqujiInput, IqujiTextarea } from "@iquji-community/web-component";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { Application } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { createApplication, updateApplication } from "./api";

export function ApplicationDialog({
  open,
  application,
  projectId,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  application?: Application;
  projectId: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (application: Application) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  useEffect(() => {
    if (open) {
      setName(application?.name ?? "");
      setDescription(application?.description ?? "");
    }
  }, [open, application?.name, application?.description]);
  const notify = useOperationNotice();
  const mutation = useMutation({
    mutationFn: () =>
      application
        ? updateApplication(application.id, { name: name.trim(), description: description.trim() })
        : createApplication(projectId, { name: name.trim(), description: description.trim() }),
    onSuccess: async (saved) => {
      flushSync(() => onOpenChange(false));
      notify(application ? t("projects.dialogAppRenamed") : t("projects.dialogAppCreated"));
      await onSaved(saved);
    },
  });
  useOperationError(mutation.error, t("common.opFailed"));
  const guard = useEntityEditorGuard({
    open,
    dirty: name !== (application?.name ?? "") || description !== (application?.description ?? ""),
    pending: mutation.isPending,
    onClose: () => onOpenChange(false),
  });
  useAutomationForm(
    application ? "application.edit" : "application.create",
    open,
    application?.id ?? projectId,
    { name, description },
    { name: setName, description: setDescription },
    guard.close,
    async () => {
      if (!name.trim() || mutation.isPending) throw Error("AUTOMATION_FORM_INVALID");
      return mutation.mutateAsync();
    },
  );
  return (
    <>
      <ExpandableFormDialog
        actions={
          <>
            <IqujiButton
              data-ops-guide-command="close"
              disabled={mutation.isPending}
              onClick={guard.close}
              variant="secondary"
            >
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              data-ops-guide-command="submit"
              disabled={!name.trim() || mutation.isPending}
              loading={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {application ? t("common.save") : t("common.create")}
            </IqujiButton>
          </>
        }
        description={
          application
            ? t("assetOverview.editApplicationDescription")
            : t("assetOverview.createApplicationDescription")
        }
        onOpenChange={(next) => {
          if (!next) guard.close();
        }}
        open={open}
        width="480px"
        title={application ? t("assetOverview.edit") : t("projects.dialogNewAppTitle")}
      >
        <div
          data-ops-guide-form={application ? "application.edit" : "application.create"}
          className="ops-form-stack ops-form-reading"
        >
          {open && (
            <ActionGuideCard form={application ? "application.edit" : "application.create"} />
          )}
          <IqujiField label={t("projects.dialogAppName")} required>
            <IqujiInput
              autoFocus
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder={t("projects.dialogAppNamePlaceholder")}
              data-ops-guide-field="name"
              value={name}
            />
          </IqujiField>
          <IqujiField label={t("common.description")}>
            <IqujiTextarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              data-ops-guide-field="description"
            />
          </IqujiField>
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}
