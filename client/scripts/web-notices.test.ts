import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import { packageDirectory, webNotices } from "./web-notices";

describe("Web 依赖许可", () => {
  it.each([
    ["C:/work/node_modules/react/index.js", "C:/work/node_modules/react"],
    ["C:\\work\\node_modules\\react\\index.js", "C:/work/node_modules/react"],
    ["C:/work/node_modules/@example/ui/index.js", "C:/work/node_modules/@example/ui"],
    ["/work/node_modules/react/index.js", "/work/node_modules/react"],
    [
      "/work/node_modules/.bun/@example+ui@1/node_modules/@example/ui/index.js",
      "/work/node_modules/.bun/@example+ui@1/node_modules/@example/ui",
    ],
    ["/work/src/main.ts", undefined],
  ])("识别模块路径 %s", (file, expected) => {
    expect(packageDirectory(file)).toBe(expected);
  });

  it("从实际 Rollup 构建中收集普通包及作用域包的许可正文", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ops-web-notices-"));
    try {
      for (const name of ["example-dependency", "@example/ui"]) {
        const dir = path.join(root, "node_modules", name);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "package.json"),
          JSON.stringify({ name, version: "1.0.0", type: "module", main: "index.js" }),
        );
        fs.writeFileSync(path.join(dir, "index.js"), "export default () => Math.random();");
        fs.writeFileSync(path.join(dir, "LICENSE"), `${name} license text`);
      }
      fs.writeFileSync(
        path.join(root, "entry.js"),
        'import one from "example-dependency"; import two from "@example/ui"; export { one, two };',
      );
      const result = await build({
        configFile: false,
        root,
        logLevel: "silent",
        plugins: [webNotices()],
        build: { write: false, lib: { entry: "entry.js", formats: ["es"] } },
      });
      const bundles = Array.isArray(result) ? result : [result];
      const asset = bundles
        .flatMap((bundle) => ("output" in bundle ? bundle.output : []))
        .find((item) => item.fileName === "third-party-notices.json");
      expect(asset?.type).toBe("asset");
      if (!asset || asset.type !== "asset") throw new Error("缺少许可资源");
      const notices = JSON.parse(String(asset.source));
      for (const name of ["example-dependency", "@example/ui"]) {
        const refs = notices.components[`${name}@1.0.0`];
        expect(refs).toHaveLength(1);
        expect(notices.notices[refs[0]]).toBe(`${name} license text`);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
