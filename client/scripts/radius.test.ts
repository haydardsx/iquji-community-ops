import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../src");
const readStyle = (file: string) => readFileSync(path.join(root, file), "utf8");

it("页面圆角沿用 Community 的变量，保留拼接直角和继承值", () => {
  const invalid: string[] = [];
  for (const file of readdirSync(root, { recursive: true })) {
    if (!file.endsWith(".css")) continue;
    const source = readStyle(file).replace(/\/\*[\s\S]*?\*\//gu, "");
    for (const [rule, value] of source.matchAll(/\bborder-(?:[a-z-]+-)?radius\s*:\s*([^;}]+)/gu)) {
      const corners = value.trim().split(/\s+/u);
      if (
        corners.some((corner) => !/^(?:0|50%|inherit|var\(--iquji-radius-[\w-]+\))$/u.test(corner))
      ) {
        invalid.push(`${file} ${rule}`);
      }
    }
  }
  expect(invalid).toEqual([]);
});

it("加载骨架与表格外框使用同一面板圆角", () => {
  const skeleton = readStyle("shared/ui/section-skeleton.css");
  const foundation = readStyle("shared/styles/ops-visual-foundation.css");
  expect(skeleton).toMatch(
    /\.ops-section-skeleton\s*\{[^}]*border-radius:\s*var\(--iquji-radius-panel\)/u,
  );
  expect(foundation).toMatch(
    /\.iquji-table-frame[^{]*\{[^}]*border-radius:\s*var\(--iquji-radius-panel\)/u,
  );
});
