import { IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import type { ReactNode } from "react";
import type { ApplicationDeploymentConfig, Server } from "@/contracts/types";
import type { ApplicationForm } from "@/features/projects/model";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";

export type EditorProps = {
  deploymentId: string;
  config: ApplicationDeploymentConfig;
  servers: Server[];
  saving: boolean;
  disabled: boolean;
  editing: boolean;
  onEdit: (value: boolean) => void;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
};

export function ConfigurationSection({
  title,
  editor,
  summary,
  children,
  guide,
  compact = false,
}: {
  title: string;
  editor: EditorProps;
  summary: ReactNode;
  children: ReactNode;
  guide: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  return (
    <section
      className="ops-deploy-section"
      data-compact={compact || undefined}
      aria-label={title}
      data-ops-guide-form={editor.editing ? guide : undefined}
      data-ops-guide-deployment={editor.deploymentId}
      data-deployment-panel={guide}
    >
      <header className="ops-deploy-section__header">
        <h3>{title}</h3>
        {compact && !editor.editing && <div className="ops-deploy-inline-summary">{summary}</div>}
        {editor.editing ? (
          <IqujiButton
            variant="secondary"
            compact
            disabled={editor.saving}
            onClick={() => editor.onEdit(false)}
          >
            {t("common.cancel")}
          </IqujiButton>
        ) : (
          <IqujiIconButton
            className="ops-deploy-section__edit"
            label={t("deploymentConfig.editSection", { title })}
            variant="secondary"
            compact
            icon={<OpsIcon decorative name="pencil" size={14} strokeWidth={1.75} />}
            data-ops-guide-open={`${guide}.edit`}
            disabled={editor.disabled || editor.saving}
            onClick={() => editor.onEdit(true)}
          />
        )}
      </header>
      {editor.editing
        ? children
        : !compact && <div className="ops-deployment-summary">{summary}</div>}
    </section>
  );
}

export function SaveSection({
  disabled,
  saving,
  onSave,
  command,
}: {
  disabled?: boolean;
  saving: boolean;
  onSave: () => Promise<void>;
  command: string;
}) {
  const { t } = useI18n();
  return (
    <div className="ops-deployment-setup__actions">
      <IqujiButton
        data-ops-guide-command={command}
        disabled={disabled || saving}
        loading={saving}
        onClick={() => void onSave().catch(() => {})}
      >
        {t("common.save")}
      </IqujiButton>
    </div>
  );
}
