import { IqujiSegmentedControl, IqujiSelect } from "@iquji-community/web-component";
import {
  IqujiSettingsContent,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import { useIqujiTheme } from "@iquji-community/web-theme";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { saveDesktopPreference } from "@/shared/desktop/preferences";
import { type IqujiLocale, useI18n } from "@/shared/i18n";
import { SettingFieldLabel } from "@/shared/ui/field-help";

export function AppearanceSettingsSection() {
  const { mode: themeMode, setMode } = useIqujiTheme();
  const { locale, setLocale: applyLocale, t } = useI18n();

  function setThemeMode(value: typeof themeMode) {
    setMode(value);
    void saveDesktopPreference("iquops.theme", value);
  }

  function setLocale(value: IqujiLocale) {
    applyLocale(value);
    void saveDesktopPreference("iquops.language", value);
  }

  useAutomationScope("appearance", "", "appearance", undefined, {
    theme: {
      value: themeMode,
      run: (value) => {
        if (value !== "system" && value !== "dark" && value !== "light")
          throw Error("AUTOMATION_FIELD_INVALID");
        setThemeMode(value);
      },
    },
    locale: {
      value: locale,
      run: (value) => {
        if (value !== "zh-CN" && value !== "en-US") throw Error("AUTOMATION_FIELD_INVALID");
        setLocale(value);
      },
    },
  });
  return (
    <IqujiSettingsContent
      description={t("settings.appearanceDesc")}
      title={t("settings.appearance")}
    >
      <IqujiSettingsSection
        className="ops-theme-section"
        description={t("settings.themeDesc")}
        title={t("settings.theme")}
      >
        <div data-ops-guide-control="appearance.theme" className="ops-theme-controls">
          <IqujiSegmentedControl
            label={t("settings.theme")}
            value={themeMode}
            options={[
              { value: "system", label: t("settings.themeSystem") },
              { value: "light", label: t("settings.themeLight") },
              { value: "dark", label: t("settings.themeDark") },
            ]}
            onChange={setThemeMode}
          />
        </div>
      </IqujiSettingsSection>

      <div className="ops-settings-group" style={{ marginTop: "var(--iquji-space-4)" }}>
        <h3 className="ops-settings-group__title">{t("settings.interface")}</h3>
        <div className="ops-settings-card">
          <div className="ops-setting-row">
            <div className="ops-setting-row__meta">
              <SettingFieldLabel label={t("settings.language")} help={t("settings.languageDesc")} />
            </div>
            <div className="ops-setting-row__control">
              <IqujiSelect<IqujiLocale>
                data-ops-guide-control="appearance.locale"
                aria-label={t("settings.language")}
                onValueChange={(val) => val && setLocale(val)}
                options={[
                  { label: t("settings.langZhCN"), value: "zh-CN" },
                  { label: t("settings.langEnUS"), value: "en-US" },
                ]}
                value={locale}
              />
            </div>
          </div>
        </div>
      </div>
    </IqujiSettingsContent>
  );
}
