import { IqujiSettingsRow } from "@iquji-community/web-component/patterns";
import type { ReactNode } from "react";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "./record-snippet";
import "./property-row.css";

export type PropertyRowProps = {
  icon?: IqujiIconName;
  label: ReactNode;
  value?: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  mono?: boolean;
  /** 有值时直接以可复制的原值展示，未配置时显示 value。 */
  copyValue?: string;
  copyLabel?: string;
  className?: string;
};

/**
 * 只读配置属性行：左侧图标与标签，右侧语义徽章、值和一键复制。
 * 结构复用 Community Web 的设置行，保留分隔线与无障碍标签语义。
 */
export function PropertyRow({
  icon,
  label,
  value,
  description,
  badge,
  mono = false,
  copyValue,
  copyLabel,
  className,
}: PropertyRowProps) {
  return (
    <IqujiSettingsRow
      align="start"
      className={`ops-property-row${className ? ` ${className}` : ""}`}
      controlClassName="ops-property-row__control"
      description={description}
      label={
        <span className="ops-property-row__label">
          {icon ? <IqujiIcon decorative name={icon} size={14} /> : null}
          <span className="ops-property-row__name">{label}</span>
        </span>
      }
      control={
        <span className="ops-property-row__value" data-mono={mono || undefined}>
          {badge ? <span className="ops-property-row__badge">{badge}</span> : null}
          {copyValue ? (
            <RecordSnippet
              inline
              alwaysCopy
              label={copyLabel ?? (typeof label === "string" ? label : undefined)}
              truncateLength={44}
              value={copyValue}
            />
          ) : (
            <span className="ops-property-row__content">{value}</span>
          )}
        </span>
      }
    />
  );
}
