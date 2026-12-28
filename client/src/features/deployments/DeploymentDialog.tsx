import { IqujiButton, IqujiField, IqujiInput } from "@iquji-community/web-component";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Deployment } from "@/contracts/deployments";
import type { Application } from "@/contracts/types";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import { createDeployment, updateDeployment } from "./api";

export function DeploymentDialog({
  open,
  applicationId,
  deployment,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  applicationId: string;
  deployment?: Application;
  onOpenChange: (open: boolean) => void;
  onSaved: (deployment: Deployment) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  useEffect(() => {
    if (open) setName(deployment?.deploymentName ?? deployment?.name ?? "");
  }, [open, deployment?.name, deployment?.deploymentName]);
  const mutation = useMutation({
    mutationFn: () =>
      deployment
        ? updateDeployment(deployment.id, { name: name.trim() })
        : createDeployment({ applicationId, name: name.trim() }),
    onSuccess: (saved) => {
      onSaved(saved);
      onOpenChange(false);
    },
  });
  useOperationError(mutation.error, t("common.opFailed"));
  const formId = deployment ? "deployment.edit" : "deployment.create";
  useAutomationForm(
    formId,
    open,
    deployment?.id ?? applicationId,
    { name },
    { name: setName },
    () => onOpenChange(false),
    async () => {
      if (!name.trim() || mutation.isPending) throw Error("AUTOMATION_FORM_INVALID");
      return mutation.mutateAsync();
    },
  );
  return (
    <ExpandableFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(deployment ? "deployments.rename" : "deployments.create")}
      description={t("deployments.independent")}
      width="460px"
      actions={
        <>
          <IqujiButton
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            data-ops-guide-command="submit"
            disabled={!name.trim() || mutation.isPending}
            loading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {t("common.save")}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-form-stack ops-form-reading" data-ops-guide-form={formId}>
        {open && <ActionGuideCard form={formId} />}
        <IqujiField label={t("deployments.name")} required>
          <IqujiInput
            autoFocus
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            data-ops-guide-field="name"
          />
        </IqujiField>
      </div>
    </ExpandableFormDialog>
  );
}
