import { IqujiButton } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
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
      <div className="ops-mcp-section-head">
        <h3 className="ops-mcp-section-title" id="ops-mcp-preset-title">
          <span className="ops-mcp-section-index">02</span>
          {t("automation.presetTitle")}
        </h3>
        <span className="ops-mcp-section-subtitle">{t("automation.presetHeaderHint")}</span>
      </div>
      <fieldset aria-label={t("automation.presetTitle")} className="ops-mcp-presets__options">
        {presets.map((preset) => (
          <IqujiButton
            aria-pressed={value === preset}
            className="ops-mcp-presets__option"
            disabled={disabled}
            key={preset}
            onClick={() => onChange(preset)}
            variant="ghost"
          >
            <span className="ops-mcp-presets__top">
              <span className="ops-mcp-presets__name">{t(`automation.preset.${preset}`)}</span>
              <span aria-hidden="true" className="ops-mcp-presets__check">
                <OpsIcon decorative name="check" size={9} />
              </span>
            </span>
            <span className="ops-mcp-presets__card-description">
              {t(`automation.presetDescription.${preset}`)}
            </span>
          </IqujiButton>
        ))}
      </fieldset>
      <p className="ops-mcp-presets__description">{t("automation.presetFooterHint")}</p>
      <span className="ops-mcp-presets__scope-note">{t("automation.presetScope")}</span>
    </section>
  );
}
