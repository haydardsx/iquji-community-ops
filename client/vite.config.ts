import { fileURLToPath, URL } from "node:url";

import { createIqujiThemePrepaintScript } from "@iquji-community/web-theme";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { webNotices } from "./scripts/web-notices";
import { opsTheme } from "./src/app/theme";

export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    webNotices(),
    {
      name: "ops-theme-prepaint",
      transformIndexHtml() {
        return [
          {
            tag: "script",
            children: createIqujiThemePrepaintScript(opsTheme),
            injectTo: "head-prepend",
          },
        ];
      },
    },
  ],
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "@base-ui/react",
      "@tanstack/react-query",
      "framer-motion",
      "@iquji-community/web-component",
      "@iquji-community/web-icons",
      "@iquji-community/web-theme",
    ],
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.IQUOPS_API_PROXY_TARGET ?? "http://127.0.0.1:3001",
        changeOrigin: false,
        ws: true,
        rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ""),
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
    environment: "node",
    server: { deps: { inline: ["zod"] } },
  },
});
