import type { IqujiThemePrepaintOptions } from "@iquji-community/web-theme";

export const opsTheme = {
  defaultMode: "system",
  density: "compact",
  // 以 Community Web 的 Linear 预设作为基础，再由 Ops 外观 token 做中性暖白与导航层级调整。
  preset: "linear",
  presetStorageKey: "iquops.themePreset",
  storageKey: "iquops.theme",
} as const satisfies IqujiThemePrepaintOptions;
