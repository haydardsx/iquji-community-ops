import { IqujiButton, IqujiSelect } from "@iquji-community/web-component";
import {
  IqujiSettingsContent,
  IqujiSettingsRow,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import {
  type IqujiResolvedTheme,
  IqujiThemeScope,
  useIqujiTheme,
} from "@iquji-community/web-theme";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { saveDesktopPreference } from "@/shared/desktop/preferences";
import { type Locale, useI18n } from "@/shared/i18n";
import { SettingFieldLabel } from "@/shared/ui/field-help";

function ThemeSample({ mode }: { mode: IqujiResolvedTheme }) {
  return (
    <IqujiThemeScope defaultMode={mode} density="compact" className="ops-theme-sample">
      <span />
      <span />
      <span />
    </IqujiThemeScope>
  );
}

export function AppearanceSettingsSection() {
  const { mode: themeMode, setMode } = useIqujiTheme();
  const { locale, setLocale: applyLocale, t } = useI18n();

  function setThemeMode(value: typeof themeMode) {
    setMode(value);
    void saveDesktopPreference("iquops.theme", value);
  }

  function setLocale(value: Locale) {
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
      <IqujiSettingsSection description={t("settings.themeDesc")} title={t("settings.theme")}>
        <div data-ops-guide-control="appearance.theme" className="ops-theme-cards-grid">
          {(["system", "light", "dark"] as const).map((mode) => (
            <IqujiButton
              key={mode}
              aria-pressed={themeMode === mode}
              className="ops-theme-card"
              compact
              variant="ghost"
              onClick={() => setThemeMode(mode)}
            >
              <div className="ops-theme-card-preview" aria-hidden="true">
                {mode !== "light" && <ThemeSample mode="dark" />}
                {mode !== "dark" && <ThemeSample mode="light" />}
              </div>
              {t(
                mode === "system"
                  ? "settings.themeSystem"
                  : mode === "light"
                    ? "settings.themeLight"
                    : "settings.themeDark",
              )}
            </IqujiButton>
          ))}
        </div>
      </IqujiSettingsSection>
      <IqujiSettingsSection title={t("settings.interface")}>
        <IqujiSettingsRow
          label={
            <SettingFieldLabel label={t("settings.language")} help={t("settings.languageDesc")} />
          }
          control={
            <IqujiSelect<Locale>
              data-ops-guide-control="appearance.locale"
              aria-label={t("settings.language")}
              onValueChange={(val) => val && setLocale(val)}
              options={[
                { label: t("settings.langZhCN"), value: "zh-CN" },
                { label: t("settings.langEnUS"), value: "en-US" },
              ]}
              value={locale}
            />
          }
        />
      </IqujiSettingsSection>
    </IqujiSettingsContent>
  );
}
