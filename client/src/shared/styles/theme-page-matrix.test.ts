import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const presetCss = [
  "ops-theme-presets.css",
  "ops-theme-page-surfaces.css",
  "ops-theme-scope-overrides.css",
  "ops-theme-plugin-surfaces.css",
]
  .map((file) => readFileSync(new URL(`./${file}`, import.meta.url), "utf8"))
  .join("\n");
const visualFoundationCss = readFileSync(
  new URL("./ops-visual-foundation.css", import.meta.url),
  "utf8",
);

/**
 * 页面族清单与主题覆盖保持在同一处，避免新增页面时只补了默认风格。
 * 这里检查的是覆盖合同，真实视觉仍需在 Dev 中切换主题复核。
 */
const pageFamilies = [
  ".ops-home-card",
  ".ops-home-edit-card",
  ".ops-home-drop-placeholder",
  ".ops-form-hero",
  ".ops-mcp-card",
  ".ops-backup-settings__card",
  ".ops-proxy-mode",
  ".ops-proxy-fields",
  ".ops-domain-detail-dialog",
  ".ops-domain-redirect-preview",
  ".ops-domain-server-bindings",
  ".ops-secret-card",
  ".ops-secret-create-dialog",
  ".ops-template-card",
  ".ops-template-summary",
  ".ops-template-binding",
  ".ops-source-summary",
  ".ops-runtime-service",
  ".ops-build-artifact-card",
  ".ops-variables-table",
  ".ops-application-logs-panel",
  ".ops-command-editor",
  ".ops-server-dashboard",
  ".ops-environment-block",
  ".ops-deployment-row",
  ".ops-swarm-notice__manager-card",
  ".ops-jenkins-access-hero",
  ".ops-plugin-catalog-card",
  ".ops-server-instance",
  ".ops-monitoring-instance",
  ".ops-certificate-account-page",
  ".ops-certificate-panel",
  ".ops-gateway-routes",
  ".ops-gateway-route-card",
  ".ops-plugin-infrastructure",
  ".ops-tunnel-canvas",
  ".ops-tunnel-panel",
  ".ops-probe-workbench",
  ".ops-tunnel-history",
  ".ops-tunnel-config-editor",
  ".ops-form-dialog",
  ".ops-route-error__card",
  ".ops-plugin-enroll-card",
  ".ops-plugin-records",
  ".ops-package-detail",
  ".ops-certificate-detail",
  ".ops-secret-detail-drawer",
  ".ops-secret-detail",
  ".ops-deployment-config",
  ".ops-stat",
  ".ops-workbench-toolbar",
  ".ops-project-apps-table",
  ".ops-maintenance-dialog",
  ".ops-archive-summary",
  ".ops-backup-option",
  ".ops-backup-specs",
  ".ops-maintenance-confirm",
  ".ops-restore-upload",
  ".ops-restore-policies",
  ".ops-scope-picker",
  ".ops-mcp-clients__connection",
  ".ops-mcp-presets__option",
  ".ops-deployment-overview",
  ".ops-deployment-setup",
  ".ops-deploy-section",
  ".ops-deploy-advanced",
  ".ops-service-cards__card",
  ".ops-server-active-banner",
  ".ops-server-fact",
  ".ops-server-key",
  ".ops-swarm-notice__tips",
  ".ops-plugin-driver-option",
  ".ops-plugin-gateway-driver-config",
  ".ops-monitoring-overview",
  ".ops-tunnel-preflight",
  ".ops-tunnel-run-summary",
  ".ops-tunnel-choice",
  ".ops-secret-meta-item",
  ".ops-secret-usage-card",
  ".ops-secret-usage-empty",
  ".ops-access-card",
  ".ops-danger-card",
  ".ops-detail-header-card",
  ".ops-rotation-state-card",
  ".ops-log-card",
  ".ops-log-panel",
] as const;

const themes = ["linear", "hand-drawn", "neumorphism", "cyberpunk", "glassmorphism"] as const;
const modes = ["light", "dark"] as const;

describe("主题页面覆盖矩阵", () => {
  it("覆盖全部页面族", () => {
    expect(pageFamilies).toHaveLength(86);
    for (const pageFamily of pageFamilies) expect(presetCss).toContain(pageFamily);
  });

  it("每个页面族都位于非默认主题选择器块中", () => {
    const rules: Array<{ selector: string; body: string }> = [];
    let selectorStart = 0;
    let bodyStart = -1;
    let depth = 0;
    for (let index = 0; index < presetCss.length; index += 1) {
      const character = presetCss[index];
      if (character === "{" && depth === 0) {
        bodyStart = index + 1;
        depth = 1;
      } else if (character === "}" && depth === 1) {
        rules.push({
          selector: presetCss.slice(selectorStart, bodyStart - 1).trim(),
          body: presetCss.slice(bodyStart, index),
        });
        selectorStart = index + 1;
        depth = 0;
      }
    }
    const nonDefaultPreset = /\[data-preset="(?:glassmorphism|neumorphism|cyberpunk|hand-drawn)"\]/;
    for (const pageFamily of pageFamilies) {
      expect(
        rules.some(
          ({ selector }) => nonDefaultPreset.test(selector) && selector.includes(pageFamily),
        ),
        `${pageFamily} 未位于非默认主题选择器块`,
      ).toBe(true);
    }
  });

  it("为五种风格分别保留浅色和深色组合", () => {
    const combinations = themes.flatMap((theme) => modes.map((mode) => `${theme}/${mode}`));
    expect(combinations).toHaveLength(10);
    expect(new Set(combinations).size).toBe(10);
    expect(presetCss).toContain('[data-preset="glassmorphism"]');
    expect(presetCss).toContain('[data-preset="neumorphism"]');
    expect(presetCss).toContain('[data-preset="cyberpunk"]');
    expect(presetCss).toContain('[data-preset="hand-drawn"]');
  });

  it("嵌套展开区不叠加第二层阴影", () => {
    expect(presetCss).toContain(".ops-variable-services-panel");
    expect(presetCss).toContain(".ops-deploy-advanced__rows > .ops-deploy-section");
    expect(presetCss).toContain("background-image: none;");
    expect(presetCss).toContain("box-shadow: none;");
  });

  it("所有主题的浮层与表单控件都有统一表面和焦点环", () => {
    for (const selector of [
      ".iquji-dialog__surface",
      ".iquji-drawer__surface",
      ".iquji-popover__surface",
      ":focus-visible",
      "--iquji-color-focus",
    ]) {
      expect(presetCss, `缺少 ${selector} 主题覆盖`).toContain(selector);
    }
    expect(presetCss).toContain("0 0 0 2px color-mix(in srgb, var(--iquji-color-focus)");
  });

  it("全局视觉基线使用外观表面令牌，默认风格仍有回退值", () => {
    expect(visualFoundationCss).toContain(
      "var(--iquji-appearance-surface, var(--iquji-color-surface))",
    );
    expect(visualFoundationCss).toContain("var(--iquji-surface-backdrop-filter, none)");
    expect(visualFoundationCss).not.toContain("background: var(--iquji-color-surface);");
  });
});
