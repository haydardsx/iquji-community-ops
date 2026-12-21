import { IqujiOverlayProvider } from "@iquji-community/web-component";
import { IqujiThemeProvider } from "@iquji-community/web-theme";
import { describe, expect, it } from "vitest";
import { opsTheme } from "@/app/theme";
import { renderToStaticMarkup } from "@/test/render";
import { AppearanceSettingsSection } from "./AppearanceSettingsSection";

describe("外观偏好", () => {
  it("使用独立的浅色和深色预览，默认选中跟随系统", () => {
    const html = renderToStaticMarkup(
      <IqujiThemeProvider {...opsTheme}>
        <IqujiOverlayProvider>
          <AppearanceSettingsSection />
        </IqujiOverlayProvider>
      </IqujiThemeProvider>,
    );
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html.match(/data-iquji-theme-scope/g)).toHaveLength(4);
    expect(html.match(/data-theme="dark"/g)).toHaveLength(2);
    expect(html.match(/data-theme="light"/g)).toHaveLength(2);
    expect(html).toContain('data-ops-guide-control="appearance.theme"');
    expect(html).toContain('data-ops-guide-control="appearance.locale"');
    expect(html).toContain('aria-label="界面语言"');
  });
});
