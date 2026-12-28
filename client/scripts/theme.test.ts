import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createIqujiThemePrepaintScript } from "@iquji-community/web-theme";
import { IQUJI_TOKENS } from "@iquji-community/web-theme/tokens";
import { describe, expect, it } from "vitest";
import { opsTheme } from "../src/app/theme";

describe("客户端主题", () => {
  it("客户端入口在共享主题之后、页面样式之前加载 Ops 外观", () => {
    const entry = readFileSync(join(import.meta.dirname, "../src/main.tsx"), "utf8");
    const styles = Array.from(entry.matchAll(/^import ["']([^"']+\.css)["']/gm), (m) => m[1]);
    const tokens = styles.indexOf("@iquji-community/web-theme/tokens.css");
    const overrides = styles.indexOf("./shared/styles/theme-override.css");
    const app = styles.indexOf("./shared/styles/app.css");
    expect(tokens).toBeGreaterThanOrEqual(0);
    expect(overrides).toBeGreaterThan(tokens);
    expect(app).toBeGreaterThan(overrides);
  });

  it.each([
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["system", true, "dark"],
    ["system", false, "light"],
    ["unknown", true, "dark"],
    [null, false, "light"],
  ] as const)("首帧读取偏好 %s，系统深色为 %s", (preference, dark, expected) => {
    const documentElement = { dataset: {}, style: {} };
    runInNewContext(createIqujiThemePrepaintScript(opsTheme), {
      document: { documentElement },
      localStorage: { getItem: (key: string) => (key === "iquops.theme" ? preference : null) },
      matchMedia: (query: string) => ({
        matches: query === "(prefers-color-scheme: dark)" && dark,
      }),
    });
    expect(documentElement).toEqual({
      dataset: { theme: expected, density: "compact", preset: "linear" },
      style: { colorScheme: expected },
    });
  });

  it("样式和组件只引用安装版本提供的主题变量", () => {
    const root = join(import.meta.dirname, "../src");
    const missing = new Set<string>();
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.(css|tsx?)$/.test(file) || /\.(test|spec)\.[^.]+$/.test(file)) continue;
      const source = readFileSync(join(root, file), "utf8");
      for (const [, name] of source.matchAll(/var\(\s*(--iquji-[\w-]+)/g)) {
        if (!Object.hasOwn(IQUJI_TOKENS.light, name)) missing.add(`${file}  ${name}`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
