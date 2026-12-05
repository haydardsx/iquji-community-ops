import { IqujiButton } from "@iquji-community/web-component";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import type { ApplicationDeploymentConfig, Server } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { ApplicationServicesSection } from "./ApplicationServicesSection";
import { type ApplicationForm, createSectionResolver, formValues } from "./model";

/** 部署编排与服务槽位编辑抽屉：独立维护目标集群、调度范围与 Swarm 服务槽位。 */
export function ApplicationServicesEditDrawer({
  open,
  applicationId,
  config,
  servers,
  saving,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  applicationId: string;
  config: ApplicationDeploymentConfig;
  servers: Server[];
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<ApplicationForm>({
    resolver: createSectionResolver(t, [
      "deploymentManagerServerId",
      "eligibleServerIds",
      "overlayNetwork",
      "services",
    ]),
    defaultValues: formValues(config),
  });

  useEffect(() => {
    if (open) form.reset(formValues(config));
  }, [config, form, open]);

  const busy = saving || submitting;
  const saveServices = async (value: ApplicationForm) => {
    setSubmitting(true);
    try {
      await onSave({
        deploymentManagerServerId: value.deploymentManagerServerId,
        eligibleServerIds: value.eligibleServerIds,
        overlayNetwork: value.overlayNetwork,
        services: value.services,
      });
      form.reset(value);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  const guard = useEntityEditorGuard({
    open,
    dirty: form.formState.isDirty,
    pending: busy,
    onClose: () => {
      form.reset(formValues(config));
      onOpenChange(false);
    },
  });

  return (
    <>
      <InspectorDrawer
        open={open}
        onClose={guard.close}
        size="lg"
        title={t("projects.servicesDrawerTitle")}
        description={t("projects.servicesDrawerDesc")}
        footer={
          <>
            <IqujiButton variant="secondary" disabled={busy} onClick={guard.close}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={busy}
              loading={busy}
              onClick={() => void form.handleSubmit(saveServices)()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-form-stack ops-form-reading">
          <ApplicationServicesSection
            form={form}
            disabled={busy}
            servers={servers}
            applicationId={applicationId}
          />
        </div>
      </InspectorDrawer>
      {guard.confirmation}
    </>
  );
}
