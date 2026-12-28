import { IqujiButton, IqujiPopover } from "@iquji-community/web-component";
import { useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";

export type PluginOption = { id: string; label: string; description: string };
export function PluginSwitcher({
  value,
  options,
  onChange,
}: {
  value: string;
  options: PluginOption[];
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const selected = options.find((item) => item.id === value);
  return (
    <div className="ops-plugin-switcher">
      <IqujiPopover
        open={open}
        onOpenChange={setOpen}
        align="start"
        popupClassName="ops-plugin-switch-menu"
        trigger={
          <IqujiButton
            compact
            disabled={options.length === 0}
            variant="ghost"
            className="ops-plugin-switch-trigger"
            aria-label={t("pluginWorkspace.switch")}
            iconEnd={<IqujiIcon decorative name="chevron-down" />}
            data-ops-guide-control="plugins.plugin"
          >
            <span>{selected?.label ?? t("pluginWorkspace.title")}</span>
            <OperationActivityDot scopes={options.map((item) => ({ pluginId: item.id }))} />
          </IqujiButton>
        }
      >
        <div role="menu" aria-label={t("pluginWorkspace.switch")}>
          {options.map((item) => (
            <IqujiButton
              key={item.id}
              variant="ghost"
              className="ops-plugin-switch-item"
              role="menuitemradio"
              aria-checked={value === item.id}
              onClick={() => {
                onChange(item.id);
                setOpen(false);
              }}
            >
              <span className="ops-plugin-switch-copy">
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </span>
              <OperationActivityDot scope={{ pluginId: item.id }} />
              {value === item.id ? <IqujiIcon decorative name="check" /> : null}
            </IqujiButton>
          ))}
        </div>
      </IqujiPopover>
    </div>
  );
}
