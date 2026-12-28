import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const sourceDirectory = fileURLToPath(new URL("../..", import.meta.url));

function collectStylesheetPaths(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return collectStylesheetPaths(path);
    return entry.isFile() && entry.name.endsWith(".css") ? [path] : [];
  });
}

describe("主题圆角令牌", () => {
  it("客户端样式中的组件圆角不再固定为像素值", () => {
    for (const path of collectStylesheetPaths(sourceDirectory)) {
      const css = readFileSync(path, "utf8");
      expect(css, path).not.toMatch(/border-radius:\s*[^;]*\b\d+(?:\.\d+)?px\b/i);
    }
  });

  it("卡片与外围面板沿用主题面板圆角", () => {
    const surfaceStyles = [
      "../../features/settings/mcp-client-cards.css",
      "../../features/settings/backup-settings.css",
      "../../features/settings/settings-reference.css",
      "../../features/plugins/certificate-account-details.css",
      "../../features/plugins/certificate-workspace.css",
      "../../features/projects/ApplicationSourceSection.css",
      "../../features/projects/ApplicationLogsSection.css",
      "../../features/servers/tabs/deployment-discovery.css",
    ];

    for (const relativePath of surfaceStyles) {
      const path = fileURLToPath(new URL(relativePath, import.meta.url));
      const css = readFileSync(path, "utf8");
      expect(css, relativePath).toContain("border-radius: var(--iquji-radius-panel);");
    }
  });
});
