import {
  IqujiButton,
  IqujiEmptyState,
  IqujiPopover,
  IqujiTag,
} from "@iquji-community/web-component";
import type { ReactNode } from "react";
import type { SecretAsset } from "@/contracts/types";
import { secretSupports } from "@/features/secrets/secrets-model";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import "./ApplicationVariableTable.css";

export function applicationCredentialOptions(
  secrets: SecretAsset[],
  purpose: "application_secret" | "registry_secret" = "application_secret",
) {
  return secrets.flatMap((asset) =>
    secretSupports(asset, purpose) && asset.materialStatus === "available" && asset.secretRef
      ? [{ value: asset.secretRef, label: asset.name }]
      : [],
  );
}

export function variableReferenceOptions(
  options: { value: string; label: string }[],
  current: string | undefined,
  unavailableLabel: string,
) {
  return current && !options.some((option) => option.value === current)
    ? [...options, { value: current, label: unavailableLabel, disabled: true }]
    : options;
}

/** 变量配置分区：直接沿用 community-web 设置分区头部与独立表格，避免外层卡片套框。 */
export function ApplicationVariableTable({
  title,
  actionLabel,
  onAdd,
  disabled,
  columns,
  count,
  emptyTitle,
  description,
  guide,
  children,
}: {
  title: string;
  actionLabel: string;
  onAdd: () => void;
  disabled: boolean;
  columns: string[];
  count: number;
  emptyTitle: string;
  description: string;
  guide?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="iquji-settings-section ops-variable-settings" aria-label={title}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-variable-section__title">
            <span>{title}</span>
            {count > 0 ? (
              <IqujiTag size="sm" tone="neutral">
                {count}
              </IqujiTag>
            ) : null}
          </h2>
          <p className="iquji-settings-section__description">{description}</p>
        </div>
        <div className="iquji-settings-section__actions">
          <div className="ops-variable-table__actions">
            {guide ? (
              <IqujiPopover
                side="bottom"
                align="end"
                sideOffset={8}
                collisionPadding={12}
                popupClassName="ops-variable-guide-popover"
                trigger={
                  <IqujiButton
                    compact
                    variant="ghost"
                    className="ops-variable-table__guide-btn"
                    iconStart={<IqujiIcon decorative name="circle-info" size={14} />}
                  >
                    {t("apps.varGuide")}
                  </IqujiButton>
                }
              >
                {guide}
              </IqujiPopover>
            ) : null}
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="plus" size={14} />}
              disabled={disabled}
              onClick={onAdd}
            >
              {actionLabel}
            </IqujiButton>
          </div>
        </div>
      </header>
      {count === 0 ? (
        <div className="iquji-surface ops-variable-empty-card">
          <IqujiEmptyState title={emptyTitle} />
        </div>
      ) : (
        <div className="ops-variables-table" data-columns={columns.length}>
          <div className="ops-variables-table__header" aria-hidden="true">
            {columns.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          {children}
        </div>
      )}
    </section>
  );
}

export function RemoveVariableButton({
  disabled,
  onClick,
  label,
}: {
  disabled: boolean;
  onClick: () => void;
  label: string;
}) {
  const { t } = useI18n();
  return (
    <IqujiButton
      className="ops-variable-remove"
      compact
      variant="ghost"
      disabled={disabled}
      aria-label={label}
      title={t("common.remove")}
      onClick={onClick}
    >
      <IqujiIcon decorative name="trash" size={14} />
    </IqujiButton>
  );
}
