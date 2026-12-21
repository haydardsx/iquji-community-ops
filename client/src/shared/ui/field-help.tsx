import {
  IqujiField,
  type IqujiFieldProps,
  IqujiIconButton,
  IqujiPopover,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useI18n } from "@/shared/i18n";
import "./field-help.css";

type HelpProps = { label: string; help: string };

export function FieldHelp({ label, help }: HelpProps) {
  const { t } = useI18n();
  return (
    <IqujiPopover
      align="start"
      collisionPadding={12}
      popupClassName="ops-field-help-popup"
      trigger={
        <IqujiIconButton
          compact
          className="ops-field-help-trigger"
          icon={<IqujiIcon name="circle-help" size={14} decorative />}
          label={t("common.fieldHelp", { label })}
        />
      }
    >
      {help}
    </IqujiPopover>
  );
}

export function SettingFieldLabel({ label, help }: HelpProps) {
  return (
    <span className="ops-setting-row__label ops-label-with-help">
      {label}
      <FieldHelp label={label} help={help} />
    </span>
  );
}

export function FieldWithHelp({
  label,
  help,
  className,
  ...props
}: Omit<IqujiFieldProps, "description" | "label"> & {
  label: string;
  help?: string;
}) {
  if (!help) return <IqujiField {...props} className={className} label={label} />;
  return (
    <div className={["ops-field-with-help", className].filter(Boolean).join(" ")}>
      <FieldHelp label={label} help={help} />
      <IqujiField {...props} label={label} description={help} />
    </div>
  );
}
