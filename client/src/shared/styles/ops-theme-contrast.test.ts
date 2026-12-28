import { readFileSync } from "node:fs";
import { IQUJI_TOKENS } from "@iquji-community/web-theme/tokens";
import { describe, expect, it } from "vitest";

const contrastCss = readFileSync(new URL("./ops-theme-contrast.css", import.meta.url), "utf8");
const themeOverrideCss = readFileSync(new URL("./theme-override.css", import.meta.url), "utf8");
const deploymentSetupCss = readFileSync(
  new URL("../../features/deployments/deployment-setup-card.css", import.meta.url),
  "utf8",
);
const deploymentPickerCss = readFileSync(
  new URL("../../features/deployments/deployment-server-picker.css", import.meta.url),
  "utf8",
);

function colorChannels(color: string): [number, number, number] {
  const normalized = color.trim().replace(/^#/, "");
  const sixDigit = normalized.length === 3 ? normalized.replace(/./g, "$&$&") : normalized;
  const value = Number.parseInt(sixDigit.slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mixHex(foreground: string, background: string, foregroundPercent: number): string {
  const foregroundChannels = colorChannels(foreground);
  const backgroundChannels = colorChannels(background);
  const amount = foregroundPercent / 100;
  const channels = foregroundChannels.map((channel, index) =>
    Math.round(channel * amount + backgroundChannels[index] * (1 - amount)),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function luminance(color: string): number {
  const channels = colorChannels(color).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

describe("主题侧栏文字对比度", () => {
  it("深色侧栏的正文、次级文字与分组标题在浅深模式均可读", () => {
    const presets = ["iquji", "glassmorphism", "neumorphism", "cyberpunk", "hand-drawn"] as const;
    const modes = ["light", "dark", "system-light", "system-dark"] as const;

    for (const preset of presets) {
      for (const mode of modes) {
        const resolvedMode = mode.endsWith("dark") ? "dark" : "light";
        const palette = IQUJI_TOKENS.presets[preset][resolvedMode];
        const sidebar =
          palette["--iquji-color-sidebar"] ?? IQUJI_TOKENS[resolvedMode]["--iquji-color-sidebar"];
        const sidebarText =
          resolvedMode === "dark"
            ? (palette["--iquji-color-text"] ?? IQUJI_TOKENS.dark["--iquji-color-text"])
            : (palette["--iquji-color-inverse-text"] ??
              IQUJI_TOKENS.light["--iquji-color-inverse-text"]);
        expect(sidebar, `${preset} / ${mode} 缺少侧栏底色`).toBeDefined();
        expect(sidebarText, `${preset} / ${mode} 缺少侧栏前景色`).toBeDefined();
        const foregrounds = [
          ["正文", sidebarText ?? "#ffffff"],
          ["次级文字", mixHex(sidebarText ?? "#ffffff", sidebar ?? "#000000", 78)],
          ["分组标题", mixHex(sidebarText ?? "#ffffff", sidebar ?? "#000000", 66)],
        ] as const;

        for (const [role, foreground] of foregrounds) {
          expect(
            contrastRatio(foreground, sidebar ?? "#000000"),
            `${preset} / ${mode} / ${role}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("默认风格的浅色辅助文字在浅底上达到正文可读阈值", () => {
    for (const surface of ["#ffffff", "#fafafa", "#f5f5f5"]) {
      expect(contrastRatio("#666666", surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(themeOverrideCss).toContain("--iquji-color-subtle: #666666;");
  });

  it("默认风格浅深侧栏各角色文字在显式模式与系统模式均可读", () => {
    const modePairs = ["light", "dark", "system-light", "system-dark"] as const;
    const palettes = {
      light: { background: "#f5f5f5", foregrounds: ["#1f1f1f", "#6b6b6b", "#666666"] },
      dark: { background: "#0f0f0e", foregrounds: ["#f0f0ed", "#b4b4ad", "#93938c"] },
    } as const;

    for (const mode of modePairs) {
      const resolvedMode = mode.endsWith("dark") ? "dark" : "light";
      const palette = palettes[resolvedMode];
      for (const foreground of palette.foregrounds) {
        expect(
          contrastRatio(foreground, palette.background),
          `默认风格 / ${mode} / ${foreground}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("只重映射侧栏语义，并为内容控件保留原有前景色", () => {
    for (const selector of [
      ".iquji-settings__navigation",
      '.iquji-split-view__pane[data-pane="navigation"]',
      ".iquji-navigation-rail",
      ".ops-workspace-sidebar",
      ".ops-plugin-navigation",
    ]) {
      expect(contrastCss).toContain(selector);
    }
    expect(contrastCss).toContain("--ops-color-sidebar-text: var(--iquji-color-inverse-text);");
    expect(contrastCss).toContain("--ops-color-sidebar-muted:");
    expect(contrastCss).toContain("--ops-color-sidebar-subtle:");
    expect(contrastCss).toContain("--ops-color-content-text");
    expect(contrastCss).toContain('.ops-selection-card[data-active="true"]');
  });

  it("非默认预设深色模式改用正文亮色，避免 inverse-text 变成深色字", () => {
    const presets = ["iquji", "glassmorphism", "neumorphism", "cyberpunk", "hand-drawn"] as const;
    for (const preset of presets) {
      const palette = IQUJI_TOKENS.presets[preset].dark;
      const sidebar =
        palette["--iquji-color-sidebar"] ?? IQUJI_TOKENS.dark["--iquji-color-sidebar"];
      const text = palette["--iquji-color-text"] ?? IQUJI_TOKENS.dark["--iquji-color-text"];
      expect(sidebar, `${preset} / dark 缺少侧栏底色`).toBeDefined();
      expect(text, `${preset} / dark 缺少正文色`).toBeDefined();
      expect(
        contrastRatio(text ?? "#ffffff", sidebar ?? "#000000"),
        `${preset} / dark`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastCss).toContain('[data-theme="dark"]');
    expect(contrastCss).toContain("--ops-color-sidebar-text: var(--iquji-color-text);");
    expect(contrastCss).toContain("@media (prefers-color-scheme: dark)");
  });

  it("部署步骤的强调色前景在五种主题的浅深模式均可读", () => {
    const presets = ["linear", "glassmorphism", "neumorphism", "cyberpunk", "hand-drawn"] as const;
    for (const preset of presets) {
      for (const mode of ["light", "dark"] as const) {
        const palette =
          preset === "linear" ? IQUJI_TOKENS[mode] : IQUJI_TOKENS.presets[preset][mode];
        const accent =
          palette["--iquji-color-accent"] ?? IQUJI_TOKENS[mode]["--iquji-color-accent"];
        const foreground =
          palette["--iquji-color-accent-contrast"] ??
          IQUJI_TOKENS[mode]["--iquji-color-accent-contrast"];
        expect(accent, `${preset} / ${mode} 缺少强调色`).toBeDefined();
        expect(foreground, `${preset} / ${mode} 缺少强调色前景`).toBeDefined();
        expect(
          contrastRatio(foreground ?? "#ffffff", accent ?? "#000000"),
          `${preset} / ${mode}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const css of [deploymentSetupCss, deploymentPickerCss]) {
      expect(css).toContain("var(--iquji-color-accent-contrast, var(--iquji-color-text))");
      expect(css).not.toContain("var(--iquji-color-on-accent, white)");
    }
  });
});
