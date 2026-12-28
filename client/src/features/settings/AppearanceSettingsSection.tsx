import { IqujiButton, IqujiSelect } from "@iquji-community/web-component";
import {
  IqujiSettingsContent,
  IqujiSettingsRow,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import {
  type IqujiResolvedTheme,
  type IqujiThemePreset,
  IqujiThemeScope,
  useIqujiTheme,
} from "@iquji-community/web-theme";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { saveDesktopPreference } from "@/shared/desktop/preferences";
import { type Locale, useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { SettingsPageTitle } from "./SettingsPageTitle";
import "./appearance-settings.css";

function ThemeSample({ mode, preset }: { mode: IqujiResolvedTheme; preset: IqujiThemePreset }) {
  return (
    <IqujiThemeScope
      defaultMode={mode}
      density="compact"
      preset={preset}
      className="ops-theme-sample"
    >
      <span />
      <span />
      <span />
    </IqujiThemeScope>
  );
}

export function AppearanceSettingsSection() {
  const { mode: themeMode, preset: themePreset, setMode, setPreset } = useIqujiTheme();
  const { locale, setLocale: applyLocale, t } = useI18n();
  const themePresets = [
    { preset: "linear", name: t("settings.themeDefault"), hint: t("settings.themeDefaultHint") },
    {
      preset: "hand-drawn",
      name: t("settings.themeHandDrawn"),
      hint: t("settings.themeHandDrawnHint"),
    },
    {
      preset: "neumorphism",
      name: t("settings.themeNeumorphism"),
      hint: t("settings.themeNeumorphismHint"),
    },
    {
      preset: "cyberpunk",
      name: t("settings.themeCyberpunk"),
      hint: t("settings.themeCyberpunkHint"),
    },
    {
      preset: "glassmorphism",
      name: t("settings.themeGlassmorphism"),
      hint: t("settings.themeGlassmorphismHint"),
    },
  ] as const;

  function setThemeMode(value: typeof themeMode) {
    setMode(value);
    void saveDesktopPreference("iquops.theme", value);
  }

  function setThemePreset(value: IqujiThemePreset) {
    setPreset(value);
    void saveDesktopPreference("iquops.themePreset", value);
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
    themePreset: {
      value: themePreset,
      run: (value) => {
        if (!themePresets.some((item) => item.preset === value))
          throw Error("AUTOMATION_FIELD_INVALID");
        setThemePreset(value as IqujiThemePreset);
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
      className="ops-appearance-settings"
      actions={<span className="ops-appearance-live">{t("settings.appearanceLive")}</span>}
      description={t("settings.appearanceDesc")}
      title={
        <SettingsPageTitle
          root={t("settings.breadcrumbRoot")}
          group={t("settings.breadcrumbPreferences")}
          page={t("settings.breadcrumbAppearance")}
          title={t("settings.appearance")}
        />
      }
    >
      <IqujiSettingsSection
        title={
          <>
            <span aria-hidden="true" className="ops-appearance-index">
              01
            </span>
            {t("settings.themeStyle")}
          </>
        }
      >
        <div data-ops-guide-control="appearance.themePreset" className="ops-theme-cards-grid">
          {themePresets.map(({ preset, name, hint }) => (
            <IqujiButton
              key={preset}
              allowLabelWrap
              aria-pressed={themePreset === preset}
              className="ops-theme-card"
              variant="ghost"
              onClick={() => setThemePreset(preset)}
            >
              <div className="ops-theme-card-preview" aria-hidden="true">
                <ThemeSample mode="light" preset={preset} />
                <ThemeSample mode="dark" preset={preset} />
              </div>
              <span className="ops-theme-meta">
                <span className="ops-theme-copy">
                  <span className="ops-theme-name">{name}</span>
                  <span className="ops-theme-hint">{hint}</span>
                </span>
                <span className="ops-theme-check" aria-hidden="true">
                  <OpsIcon decorative name="check" size={12} strokeWidth={3} />
                </span>
              </span>
            </IqujiButton>
          ))}
        </div>
      </IqujiSettingsSection>
      <IqujiSettingsSection
        title={
          <>
            <span aria-hidden="true" className="ops-appearance-index">
              02
            </span>
            {t("settings.themeMode")}
          </>
        }
      >
        <div data-ops-guide-control="appearance.theme" className="ops-theme-mode-grid">
          {[
            {
              mode: "system",
              name: t("settings.themeSystem"),
              hint: t("settings.themeSystemHint"),
            },
            { mode: "light", name: t("settings.themeLight"), hint: t("settings.themeLightHint") },
            { mode: "dark", name: t("settings.themeDark"), hint: t("settings.themeDarkHint") },
          ].map(({ mode, name, hint }) => (
            <IqujiButton
              key={mode}
              allowLabelWrap
              aria-pressed={themeMode === mode}
              className="ops-theme-mode-card"
              variant="ghost"
              onClick={() => setThemeMode(mode as typeof themeMode)}
            >
              <span className="ops-theme-mode-copy">
                <span className="ops-theme-name">{name}</span>
                <span className="ops-theme-hint">{hint}</span>
              </span>
              <span className="ops-theme-check" aria-hidden="true">
                <OpsIcon decorative name="check" size={12} strokeWidth={3} />
              </span>
            </IqujiButton>
          ))}
        </div>
      </IqujiSettingsSection>
      <IqujiSettingsSection
        title={
          <>
            <span aria-hidden="true" className="ops-appearance-index">
              03
            </span>
            {t("settings.interface")}
          </>
        }
      >
        <IqujiSettingsRow
          className="ops-appearance-language"
          description={t("settings.languageScope")}
          label={t("settings.language")}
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
