import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";
import { licenseTexts, NoticeIndex } from "./notices";

export function packageDirectory(file: string) {
  // Rollup 的模块 ID 使用正斜杠，realpath 在 Windows 返回反斜杠。
  const normalized = file.replaceAll("\\", "/");
  const marker = "/node_modules/";
  const boundary = normalized.lastIndexOf(marker);
  if (boundary < 0) return;
  const start = boundary + marker.length;
  const parts = normalized.slice(start).split("/");
  const name = parts.slice(0, parts[0].startsWith("@") ? 2 : 1);
  return normalized.slice(0, start) + name.join("/");
}

function modulePackage(id: string) {
  if (/^\0(?:vite\/|commonjsHelpers\.js$)/.test(id)) {
    return path.dirname(createRequire(import.meta.url).resolve("vite/package.json"));
  }
  const file = id.replace(/^\0/, "").split("?")[0];
  if (!packageDirectory(file) || !fs.existsSync(file)) return;
  const root = packageDirectory(fs.realpathSync(file));
  if (!root) throw new Error("依赖实际路径不在已安装包内");
  return path.normalize(root);
}

export function webNotices(): Plugin {
  return {
    name: "third-party-notices",
    apply: "build",
    generateBundle(_options, bundle) {
      const roots = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        for (const [id, info] of Object.entries(chunk.modules)) {
          if (!info.renderedLength && !/\.css(?:\?|$)/.test(id)) continue;
          const root = modulePackage(id);
          if (root) roots.add(root);
        }
      }
      const index = new NoticeIndex();
      for (const root of roots) {
        const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
        index.add(`${pkg.name}@${pkg.version}`, licenseTexts(root));
      }
      if (!roots.size) throw new Error("未识别到 Web 依赖");
      this.emitFile({
        type: "asset",
        fileName: "third-party-notices.json",
        source: index.serialize(),
      });
    },
  };
}
