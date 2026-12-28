import { IqujiDialog } from "@iquji-community/web-component";
import { IqujiFormSteps, type IqujiFormStepsProps } from "@iquji-community/web-component/patterns";
import type { ReactNode } from "react";
import { useI18n } from "@/shared/i18n";
import "./maintenance-step-dialog.css";

type MaintenanceStepDialogProps<Step extends string> = {
  open: boolean;
  busy: boolean;
  title: string;
  tag: string;
  className: string;
  navigation: IqujiFormStepsProps<Step>;
  actions: ReactNode;
  hint?: string;
  ready?: boolean;
  onClose: () => void;
  children: ReactNode;
};

/** 备份和本地维护共用紧凑步骤条。步骤可用性及提交前置条件由各自的流程判断。 */
export function MaintenanceStepDialog<Step extends string>({
  open,
  busy,
  title,
  tag,
  className,
  navigation,
  actions,
  hint,
  ready = true,
  onClose,
  children,
}: MaintenanceStepDialogProps<Step>) {
  const { t } = useI18n();
  return (
    <IqujiDialog
      className={`ops-maintenance-dialog ${className}`}
      closeLabel={t("common.close")}
      destroyOnClose
      mandatory={busy}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      open={open}
      size="md"
      title={
        <span className="ops-maintenance-title">
          {title}
          <small>{tag}</small>
        </span>
      }
      headerActions={
        <IqujiFormSteps
          {...navigation}
          className="ops-maintenance-steps"
          steps={
            busy ? navigation.steps.map((step) => ({ ...step, disabled: true })) : navigation.steps
          }
        />
      }
      actions={
        <>
          {hint && (
            <span className="ops-maintenance-hint" role="status" data-ready={ready} title={hint}>
              <span>{hint}</span>
            </span>
          )}
          <div className="ops-maintenance-buttons">{actions}</div>
        </>
      }
    >
      {children}
    </IqujiDialog>
  );
}
