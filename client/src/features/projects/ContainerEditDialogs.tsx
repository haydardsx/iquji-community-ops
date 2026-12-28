import { IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import { useEffect, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { ApplicationCommandField } from "./ApplicationCommandField";
import { FormSelect, FormText } from "./ApplicationFields";
import { type ApplicationForm, createSectionResolver, formValues } from "./model";
import { nextVolumeDefaults } from "./schemas";

export type ContainerCommandName = "command" | "healthCommand" | "logCommand" | "initializeCommand";

type DialogProps = {
  open: boolean;
  config: ApplicationDeploymentConfig;
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
};

/** 具名端口列表管理弹窗。 */
export function ContainerPortsDialog({ open, config, saving, onOpenChange, onSave }: DialogProps) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<ApplicationForm>({
    resolver: createSectionResolver(t, ["ports"]),
    defaultValues: formValues(config),
  });
  const ports = useFieldArray({ control: form.control, name: "ports" });

  useEffect(() => {
    if (open) form.reset(formValues(config));
  }, [config, form, open]);

  const busy = saving || submitting;
  const submit = async (value: ApplicationForm) => {
    setSubmitting(true);
    try {
      await onSave({
        ports: value.ports,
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
      <ExpandableFormDialog
        open={open}
        width="600px"
        expandable
        title={t("projects.editPortsTitle")}
        description={t("projects.portsDesc")}
        onOpenChange={(next) => {
          if (!next) guard.close();
        }}
        actions={
          <>
            <IqujiButton variant="secondary" disabled={busy} onClick={guard.close}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={busy}
              loading={busy}
              onClick={() => void form.handleSubmit(submit)()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-form-stack">
          <div
            className="ops-list-editor-toolbar"
            data-empty={!ports.fields.length ? "true" : undefined}
          >
            {!ports.fields.length ? (
              <span className="ops-muted">{t("projects.emptyPorts")}</span>
            ) : null}
            <IqujiButton
              compact
              variant="secondary"
              disabled={busy}
              iconStart={<IqujiIcon decorative name="plus" size={14} />}
              onClick={() =>
                ports.append({
                  name: ports.fields.length ? "" : "web",
                  protocol: "http",
                  targetPort: 80,
                })
              }
            >
              {t("projects.addPort")}
            </IqujiButton>
          </div>
          {ports.fields.length ? (
            <div className="ops-flat-list">
              {ports.fields.map((field, index) => (
                <div className="ops-container-item-row" key={field.id}>
                  <div className="ops-form-grid ops-dialog-port-fields">
                    <FormText
                      form={form}
                      disabled={busy}
                      className="ops-col-span-2"
                      name={`ports.${index}.name`}
                      label={t("common.name")}
                    />
                    <FormSelect
                      form={form}
                      disabled={busy}
                      name={`ports.${index}.protocol`}
                      label={t("projects.protocol")}
                      options={["http", "tcp", "udp"].map((value) => ({
                        value,
                        label: value.toUpperCase(),
                      }))}
                    />
                    <FormText
                      form={form}
                      disabled={busy}
                      name={`ports.${index}.targetPort`}
                      type="number"
                      label={t("projects.containerPort")}
                    />
                  </div>
                  <IqujiIconButton
                    label={t("common.remove")}
                    icon={<IqujiIcon decorative name="trash" size={14} />}
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      ports.remove(index);
                    }}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}

/** 持久卷列表管理弹窗。 */
export function ContainerVolumesDialog({
  open,
  config,
  saving,
  onOpenChange,
  onSave,
}: DialogProps) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<ApplicationForm>({
    resolver: createSectionResolver(t, ["volumes"]),
    defaultValues: formValues(config),
  });
  const volumes = useFieldArray({ control: form.control, name: "volumes" });
  const watchedVolumes = useWatch({ control: form.control, name: "volumes" });
  const serializedVolumes = JSON.stringify(watchedVolumes ?? []);

  useEffect(() => {
    if (open) form.reset(formValues(config));
  }, [config, form, open]);

  useEffect(() => {
    if (open && form.formState.isDirty && serializedVolumes) {
      void form.trigger("volumes");
    }
  }, [form, open, serializedVolumes]);

  const busy = saving || submitting;

  const submit = async (value: ApplicationForm) => {
    setSubmitting(true);
    try {
      await onSave({ volumes: value.volumes });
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
      <ExpandableFormDialog
        open={open}
        width="640px"
        expandable
        title={t("projects.editVolumesTitle")}
        description={t("projects.volumesDesc")}
        onOpenChange={(next) => {
          if (!next) guard.close();
        }}
        actions={
          <>
            <IqujiButton variant="secondary" disabled={busy} onClick={guard.close}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={busy}
              loading={busy}
              onClick={() => void form.handleSubmit(submit)()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-form-stack ops-volume-editor">
          {volumes.fields.length ? (
            <div className="ops-flat-list">
              {volumes.fields.map((field, index) => (
                <div className="ops-volume-row" key={field.id}>
                  <div className="ops-form-grid ops-dialog-volume-fields">
                    <FormText
                      form={form}
                      disabled={busy}
                      name={`volumes.${index}.name`}
                      label={t("projects.volumeName")}
                      placeholder="data"
                      help={t("projects.volumeNameHelp")}
                      required
                    />
                    <FormText
                      form={form}
                      disabled={busy}
                      name={`volumes.${index}.target`}
                      label={t("projects.mountTarget")}
                      placeholder="/data"
                      help={t("projects.volumeTargetHelp")}
                      required
                    />
                  </div>
                  <IqujiIconButton
                    className="ops-volume-row__remove"
                    label={t("common.remove")}
                    icon={<IqujiIcon decorative name="trash" size={14} />}
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      volumes.remove(index);
                      void form.trigger("volumes");
                    }}
                  />
                </div>
              ))}
            </div>
          ) : null}
          <div
            className="ops-list-editor-toolbar"
            data-empty={!volumes.fields.length ? "true" : undefined}
          >
            {!volumes.fields.length ? (
              <span className="ops-muted">{t("projects.emptyVolumes")}</span>
            ) : null}
            <IqujiButton
              compact
              variant="secondary"
              disabled={busy}
              iconStart={<IqujiIcon decorative name="plus" size={14} />}
              onClick={() => volumes.append(nextVolumeDefaults(form.getValues("volumes") ?? []))}
            >
              {t("projects.addVolume")}
            </IqujiButton>
          </div>
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}

/** 单个容器命令与脚本编辑弹窗（支持可伸缩展开编辑较长脚本）。 */
export function ContainerCommandDialog({
  commandName,
  config,
  saving,
  onClose,
  onSave,
}: {
  commandName: ContainerCommandName | null;
  config: ApplicationDeploymentConfig;
  saving: boolean;
  onClose: () => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const open = commandName !== null;
  const form = useForm<ApplicationForm>({
    resolver: commandName ? createSectionResolver(t, [commandName]) : undefined,
    defaultValues: formValues(config),
  });

  useEffect(() => {
    if (commandName) form.reset(formValues(config));
  }, [commandName, config, form]);

  const busy = saving || submitting;
  const label = commandName ? t(`projects.${commandName}`) : "";

  const submit = async (value: ApplicationForm) => {
    if (!commandName) return;
    setSubmitting(true);
    try {
      await onSave({ [commandName]: value[commandName] });
      form.reset(value);
      onClose();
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
      onClose();
    },
  });

  return (
    <>
      <ExpandableFormDialog
        open={open}
        width="640px"
        expandable
        title={commandName ? t("projects.editCommandTitle", { label }) : ""}
        onOpenChange={(next) => {
          if (!next) guard.close();
        }}
        actions={
          <>
            <IqujiButton variant="secondary" disabled={busy} onClick={guard.close}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={busy}
              loading={busy}
              onClick={() => void form.handleSubmit(submit)()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
      >
        {commandName ? (
          <ApplicationCommandField
            form={form}
            disabled={busy}
            name={commandName}
            label={label}
            variant="embedded"
          />
        ) : null}
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}
