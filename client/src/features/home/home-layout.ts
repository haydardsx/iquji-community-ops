import { saveDesktopPreference } from "@/shared/desktop/preferences";
import type { HomeCard, HomeCardSize, HomeLayout, HomeLayoutEntry } from "./home-card-types";

export const HOME_LAYOUT_KEY = "iquops.homeLayout";
const sizes: HomeCardSize[] = ["small", "medium", "large"];

export function defaultHomeLayout(cards: HomeCard[]): HomeLayout {
  return {
    version: 1,
    cards: cards.map((card) => ({ id: card.id, visible: true, size: card.defaultSize })),
  };
}

function validEntry(value: unknown): value is HomeLayoutEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as HomeLayoutEntry).id === "string" &&
    typeof (value as HomeLayoutEntry).visible === "boolean" &&
    sizes.includes((value as HomeLayoutEntry).size)
  );
}

export function normalizeHomeLayout(raw: unknown, cards: HomeCard[]): HomeLayout {
  const fallback = defaultHomeLayout(cards);
  if (typeof raw !== "object" || raw === null || (raw as HomeLayout).version !== 1) return fallback;
  const known = new Map(cards.map((card) => [card.id, card]));
  const entries: HomeLayoutEntry[] = [];
  const seen = new Set<string>();
  if (Array.isArray((raw as HomeLayout).cards)) {
    for (const entry of (raw as HomeLayout).cards) {
      if (!validEntry(entry) || !known.has(entry.id) || seen.has(entry.id)) continue;
      entries.push(entry);
      seen.add(entry.id);
    }
  }
  return {
    version: 1,
    cards: [
      ...entries,
      ...cards
        .filter((card) => !seen.has(card.id))
        .map((card) => ({ id: card.id, visible: true, size: card.defaultSize })),
    ],
  };
}

export function readHomeLayout(): unknown {
  try {
    const value = window.localStorage.getItem(HOME_LAYOUT_KEY);
    return value ? JSON.parse(value) : undefined;
  } catch {
    return undefined;
  }
}

export function persistHomeLayout(layout: HomeLayout) {
  const value = JSON.stringify(layout);
  try {
    window.localStorage.setItem(HOME_LAYOUT_KEY, value);
  } catch {
    // 禁用站点存储时，桌面偏好仍会尝试保存。
  }
  void saveDesktopPreference(HOME_LAYOUT_KEY, value);
}
