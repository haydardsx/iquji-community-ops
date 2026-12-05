import { IqujiButton } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import type { PermissionPreset } from "./automation-presets";

const presets: PermissionPreset[] = ["guide", "readonly", "operations", "custom"];

export function McpPermissionPresets({
  value,
  disabled,
  onChange,
}: {
  value: PermissionPreset;
  disabled: boolean;
  onChange: (preset: PermissionPreset) => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="ops-mcp-preset-title" className="ops-mcp-presets">
      <h3 className="ops-form-section__title" id="ops-mcp-preset-title">
        {t("automation.presetTitle")}
      </h3>
      <div className="ops-mcp-presets__options">
        {presets.map((preset) => (
          <IqujiButton
            aria-pressed={value === preset}
            className="ops-mcp-presets__option"
            disabled={disabled}
            key={preset}
            onClick={() => onChange(preset)}
            variant="ghost"
          >
            {t(`automation.preset.${preset}`)}
          </IqujiButton>
        ))}
      </div>
      <p className="ops-mcp-presets__description">{t(`automation.presetDescription.${value}`)}</p>
      {value !== "custom" ? (
        <p className="ops-mcp-presets__description">{t("automation.presetScope")}</p>
      ) : null}
    </section>
  );
}
