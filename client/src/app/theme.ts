import type { IqujiThemePrepaintOptions } from "@iquji-community/web-theme";

export const opsTheme = {
  preset: "iquji",
  defaultMode: "system",
  density: "compact",
  storageKey: "iquops.theme",
} as const satisfies IqujiThemePrepaintOptions;
