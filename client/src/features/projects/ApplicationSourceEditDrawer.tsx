import { IqujiButton } from "@iquji-community/web-component";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import type { ApplicationDeploymentConfig, SecretAsset, Server } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { ApplicationSourceSection } from "./ApplicationConfigSections";
import { useApplicationSourceControls } from "./application-source-controls";
import { type ApplicationForm, createSectionResolver, formValues } from "./model";

/** 来源配置独立编辑抽屉：集中填写仓库、镜像或软件包参数，并在保存时原子写回部署配置。 */
export function ApplicationSourceEditDrawer({
  open,
  visible,
  applicationId,
  config,
  servers,
  secrets,
  saving,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  visible: boolean;
  applicationId: string;
  config: ApplicationDeploymentConfig;
  servers: Server[];
  secrets: SecretAsset[];
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<ApplicationForm>({
    resolver: createSectionResolver(t, ["source", "registry", "buildServerId"]),
    defaultValues: formValues(config),
  });

  useEffect(() => {
    if (open) form.reset(formValues(config));
  }, [config, form, open]);

  const busy = saving || submitting;
  const saveSource = async (value: ApplicationForm) => {
    if (config.sourceConfig && value.source.provider === "git" && !value.source.repositoryUrl) {
      form.setError("source.repositoryUrl", { message: t("apps.repoUrlRequired") });
      throw new Error(t("apps.repoPrompt"));
    }
    setSubmitting(true);
    try {
      await onSave({
        source: value.source,
        registry: value.registry,
        buildServerId: value.buildServerId,
      });
      form.reset(value);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  useApplicationSourceControls(applicationId, visible, form, saveSource, open, onOpenChange);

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
        size="md"
        title={t("projects.sourceOverviewTitle")}
        description={t("projects.sourceDialogDesc")}
        footer={
          <>
            <IqujiButton
              data-ops-guide-command="close"
              variant="secondary"
              disabled={busy}
              onClick={guard.close}
            >
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              data-ops-guide-command="submit"
              disabled={busy}
              loading={busy}
              onClick={() => void form.handleSubmit(saveSource)()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-form-stack ops-form-reading" data-ops-guide-form="application.source">
          <ApplicationSourceSection
            form={form}
            disabled={busy}
            servers={servers}
            secrets={secrets}
          />
        </div>
      </InspectorDrawer>
      {guard.confirmation}
    </>
  );
}
