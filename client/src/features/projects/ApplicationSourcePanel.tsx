import { IqujiButton } from "@iquji-community/web-component";
import { useEffect, useState } from "react";
import { type FieldErrors, useForm } from "react-hook-form";
import type { ApplicationDeploymentConfig, SecretAsset, Server } from "@/contracts/types";
import { clearDeploymentDraft, useDeploymentDraft } from "@/features/deployments/deployment-draft";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ApplicationSourceSection, gitCredentialOptions } from "./ApplicationConfigSections";
import { ApplicationSourceOverview } from "./ApplicationSourceOverview";
import { useApplicationSourceControls } from "./application-source-controls";
import { type ApplicationForm, createSectionResolver, formValues } from "./model";

type SourcePanelProps = {
  deploymentId: string;
  config: ApplicationDeploymentConfig;
  servers: Server[];
  secrets: SecretAsset[];
  saving: boolean;
  disabled: boolean;
  editing: boolean;
  visible?: boolean;
  onEditingChange: (value: boolean) => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
};
type SourceDraft = Pick<ApplicationForm, "source" | "registry" | "buildServerId">;

export function ApplicationSourcePanel(props: SourcePanelProps) {
  const { editing, deploymentId, disabled, saving, onEditingChange } = props;
  const edit = () => onEditingChange(true);
  useAutomationOpener(
    "application.source",
    edit,
    props.visible !== false && !disabled && !saving && !editing,
  );
  return editing ? (
    <SourceEditor key={deploymentId} {...props} />
  ) : (
    <ApplicationSourceOverview
      key={deploymentId}
      config={props.config}
      servers={props.servers}
      secrets={props.secrets}
      disabled={disabled || saving}
      onEdit={edit}
    />
  );
}

function SourceEditor({
  deploymentId,
  config,
  servers,
  secrets,
  saving,
  disabled,
  visible = true,
  onEditingChange,
  onSave,
}: SourcePanelProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useDeploymentDraft<SourceDraft | undefined>(
    deploymentId,
    "source.fields",
    undefined,
  );
  const [step, setStep] = useDeploymentDraft(deploymentId, "source.step", 1);
  const [advanced, setAdvanced] = useDeploymentDraft(deploymentId, "source.advanced", false);
  const [ready, setReady] = useState(false);
  const form = useForm<ApplicationForm>({
    resolver: createSectionResolver(t, ["source", "registry", "buildServerId"]),
    defaultValues: { ...formValues(config), ...draft },
  });

  useEffect(() => {
    const subscription = form.watch(() => {
      const { source, registry, buildServerId } = form.getValues();
      setDraft({ source, registry, buildServerId });
    });
    return () => subscription.unsubscribe();
  }, [form, setDraft]);

  const provider = form.watch("source.provider");
  const git = provider === "git";
  const final = step === 3 || provider === "image";
  const busy = disabled || saving || form.formState.isSubmitting;
  const selectStep = (next: number, revealAdvanced?: boolean) => {
    if (next === 2 && step !== 2) setReady(false);
    setStep(next);
    if (revealAdvanced !== undefined) setAdvanced(revealAdvanced);
  };
  const close = () => {
    for (const key of ["source.fields", "source.step", "source.advanced"]) {
      clearDeploymentDraft(deploymentId, key);
    }
    onEditingChange(false);
  };
  const checkRepository = () => {
    if (!git || form.getValues("source.repositoryUrl").trim()) return true;
    selectStep(1);
    form.setError("source.repositoryUrl", { message: t("deploymentSource.needRepository") });
    return false;
  };
  const next = async () => {
    if (busy || !checkRepository()) return;
    if (git) {
      if (step === 1 && !(await form.trigger(["source.repositoryUrl", "source.ref"]))) return;
      if (step === 2 && !ready) return;
    } else {
      const valid =
        step === 1
          ? await form.trigger(["source.packageManager", "source.packageName", "source.version"])
          : await form.trigger("source.baseImage");
      if (!valid) return;
    }
    selectStep(step + 1);
  };

  const revealErrors = ({ source, registry, buildServerId }: FieldErrors<ApplicationForm>) => {
    if (git) {
      if (source?.repositoryUrl || source?.ref || source?.refType) selectStep(1);
      else if (buildServerId) selectStep(2);
      else
        selectStep(
          3,
          Boolean(
            registry || source?.sourcePath || source?.jenkinsfilePath || source?.registryMirrorUrl,
          ),
        );
    } else if (provider === "package") {
      if (source?.packageName || source?.packageManager || source?.version) selectStep(1);
      else selectStep(source?.baseImage ? 2 : 3);
    } else {
      selectStep(1, Boolean(source?.registryMirrorUrl));
    }
  };
  const submit = async () => {
    if (busy || !checkRepository()) throw Error("AUTOMATION_FORM_INVALID");
    await form.handleSubmit(
      async ({ source, registry, buildServerId }) => {
        if (git && !servers.some((server) => server.id === buildServerId)) {
          selectStep(2);
          form.setError("buildServerId", { message: t("deploymentSource.needBuilder") });
          throw Error("AUTOMATION_FORM_INVALID");
        }
        if (
          git &&
          gitCredentialOptions(secrets, source.authSecretRef, t).some((option) => option.disabled)
        ) {
          selectStep(3);
          form.setError("source.authSecretRef", { message: t("projects.credentialUnavailable") });
          throw Error("AUTOMATION_FORM_INVALID");
        }
        await onSave(git ? { source, registry, buildServerId } : { source });
        close();
      },
      (errors) => {
        revealErrors(errors);
        throw Error("AUTOMATION_FORM_INVALID");
      },
    )();
  };

  useApplicationSourceControls(deploymentId, form, visible, busy, selectStep, close, submit);

  return (
    <section
      className="ops-deployment-setup ops-source-editor"
      data-ops-guide-form="application.source"
      data-ops-guide-deployment={deploymentId}
      aria-label={t("projects.sourceOverviewTitle")}
    >
      <fieldset className="ops-deployment-setup__form" disabled={busy}>
        <ApplicationSourceSection
          form={form}
          disabled={busy}
          servers={servers}
          secrets={secrets}
          deploymentId={deploymentId}
          runtimeKind={config.runtimeKind ?? "docker"}
          step={step}
          onEdit={selectStep}
          advanced={advanced}
          onAdvancedChange={setAdvanced}
          onReadyChange={setReady}
        />
        <div className="ops-deployment-setup__actions">
          <IqujiButton
            variant="secondary"
            disabled={busy}
            data-ops-guide-command="close"
            onClick={close}
          >
            {t("common.cancel")}
          </IqujiButton>
          {final ? (
            <IqujiButton
              disabled={busy}
              loading={saving || form.formState.isSubmitting}
              data-ops-guide-command="submit"
              onClick={() =>
                void submit().catch(() => {
                  // 字段错误由当前表单展示，接口错误由部署工作区统一提示。
                })
              }
            >
              {t("common.save")}
            </IqujiButton>
          ) : (
            <IqujiButton
              disabled={busy || (git && step === 2 && !ready)}
              onClick={() => void next()}
            >
              {t("deploymentSource.next")}
            </IqujiButton>
          )}
        </div>
      </fieldset>
    </section>
  );
}
