import { afterEach, expect, it, vi } from "vitest";

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/shared/api/client", () => ({ fetchJson }));

import { initializeDesktopPreferences, saveDesktopPreference } from "./preferences";

afterEach(() => {
  vi.unstubAllGlobals();
  fetchJson.mockReset();
});

it("重新打开的窗口先恢复数据库偏好，再导入当前窗口独有的旧值", async () => {
  const local = new Map([["iquops.language", "en-US"]]);
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: { invoke: vi.fn() },
    localStorage: {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => local.set(key, value),
    },
  });
  fetchJson.mockResolvedValueOnce({
    "iquops.theme": "dark",
    "iquops.themePreset": "hand-drawn",
    "iquops.sidebarCollapsed": "true",
  });
  await initializeDesktopPreferences();
  expect(local.get("iquops.theme")).toBe("dark");
  expect(local.get("iquops.themePreset")).toBe("hand-drawn");
  expect(local.get("iquops.sidebarCollapsed")).toBe("true");
  expect(fetchJson).toHaveBeenNthCalledWith(2, "desktop/preferences", {
    method: "PUT",
    body: { key: "iquops.language", value: "en-US" },
  });
  await saveDesktopPreference("iquops.themePreset", "glassmorphism");
  expect(fetchJson).toHaveBeenLastCalledWith("desktop/preferences", {
    method: "PUT",
    body: { key: "iquops.themePreset", value: "glassmorphism" },
  });
  await saveDesktopPreference("iquops.theme", "light");
  expect(fetchJson).toHaveBeenLastCalledWith("desktop/preferences", {
    method: "PUT",
    body: { key: "iquops.theme", value: "light" },
  });
  await saveDesktopPreference(
    "iquops.homeLayout",
    JSON.stringify({
      version: 1,
      cards: [{ id: "asset.projects", visible: true, size: "medium" }],
    }),
  );
  expect(fetchJson).toHaveBeenLastCalledWith("desktop/preferences", {
    method: "PUT",
    body: {
      key: "iquops.homeLayout",
      value: JSON.stringify({
        version: 1,
        cards: [{ id: "asset.projects", visible: true, size: "medium" }],
      }),
    },
  });
});
