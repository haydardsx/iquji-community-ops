import { IqujiOverlayProvider } from "@iquji-community/web-component";
import { IqujiThemeProvider } from "@iquji-community/web-theme";
import { describe, expect, it } from "vitest";
import { opsTheme } from "@/app/theme";
import { renderToStaticMarkup } from "@/test/render";
import { AppearanceSettingsSection } from "./AppearanceSettingsSection";

function renderAppearance(locale: "zh-CN" | "en-US" = "zh-CN") {
  return renderToStaticMarkup(
    <IqujiThemeProvider {...opsTheme}>
      <IqujiOverlayProvider>
        <AppearanceSettingsSection />
      </IqujiOverlayProvider>
    </IqujiThemeProvider>,
    locale,
  );
}

describe("外观偏好", () => {
  it("展示五种主题风格与三种明暗模式，默认选中默认风格和跟随系统", () => {
    const html = renderAppearance();
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(6);
    expect(html.match(/data-iquji-theme-scope/g)).toHaveLength(10);
    expect(html.match(/data-theme="dark"/g)).toHaveLength(5);
    expect(html.match(/data-theme="light"/g)).toHaveLength(5);
    for (const preset of ["linear", "hand-drawn", "neumorphism", "cyberpunk", "glassmorphism"])
      expect(html.match(new RegExp(`data-preset="${preset}"`, "g"))).toHaveLength(2);
    expect(html).toContain('data-ops-guide-control="appearance.themePreset"');
    expect(html).toContain('data-ops-guide-control="appearance.theme"');
    expect(html).toContain("默认风格");
    expect(html).toContain("手绘风");
    expect(html).toContain("新拟态");
    expect(html).toContain("赛博朋克");
    expect(html).toContain("玻璃拟态");
    expect(html).toContain('data-ops-guide-control="appearance.locale"');
    expect(html).toContain('aria-label="界面语言"');
  });

  it("主题预览保留说明、即时生效提示与界面语言行", () => {
    const html = renderAppearance();
    expect(html).toContain("ops-settings-breadcrumb");
    expect(html).toContain("实时生效");
    expect(html).toContain("自动跟随系统外观");
    expect(html).toContain("Ops 当前默认的中性风格");
    expect(html).toContain("低光环境专注深灰");
    expect(html).toContain("设置导航、提示与日志的显示语言。");
    expect(html).not.toContain("跟随系统或固定浅色、深色。");
    expect(html).not.toContain("语言与排版展示偏好");
    expect(html).not.toContain("ops-field-help-trigger");
  });

  it("英文模式使用英文主题说明与语言控件标签", () => {
    const html = renderAppearance("en-US");
    expect(html).toContain("Applies immediately");
    expect(html).toContain("Follow system appearance");
    expect(html).toContain('aria-label="Language"');
    expect(html).not.toContain("ops-field-help-trigger");
  });
});
