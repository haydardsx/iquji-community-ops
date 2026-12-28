import { fetchJson } from "@/shared/api/client";
import { isTauriDesktop } from "./external-url";

export const desktopPreferenceKeys = [
  "iquops.theme",
  "iquops.themePreset",
  "iquops.language",
  "iquops.sidebarCollapsed",
  "iquops.homeLayout",
] as const;
type PreferenceKey = (typeof desktopPreferenceKeys)[number];

const path = "desktop/preferences";
let pending: Promise<void> = Promise.resolve();
let ready = false;
const persisted = new Map<PreferenceKey, string>();

export async function initializeDesktopPreferences() {
  if (!isTauriDesktop()) return;
  const saved = await fetchJson<Partial<Record<PreferenceKey, string>>>(path);
  for (const key of desktopPreferenceKeys) {
    const value = saved[key];
    if (value !== undefined) {
      window.localStorage.setItem(key, value);
      persisted.set(key, value);
    }
  }
  ready = true;
  // 首次升级时导入当前窗口已有的偏好；之后均从本机数据库恢复。
  for (const key of desktopPreferenceKeys) {
    const value = window.localStorage.getItem(key);
    if (value !== null && saved[key] === undefined) await saveDesktopPreference(key, value);
  }
}

export function saveDesktopPreference(key: PreferenceKey, value: string) {
  if (!ready) return Promise.resolve();
  pending = pending
    .then(async () => {
      if (persisted.get(key) === value) return;
      await fetchJson(path, { method: "PUT", body: { key, value } });
      persisted.set(key, value);
    })
    .catch(() => {
      // 保留窗口内的偏好，下一次设置时仍可重试。
    });
  return pending;
}
