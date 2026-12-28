import { saveDesktopPreference } from "@/shared/desktop/preferences";
import type { HomeCard, HomeCardSize, HomeLayout, HomeLayoutEntry } from "./home-card-types";

export const HOME_LAYOUT_KEY = "iquops.homeLayout";
const sizes: HomeCardSize[] = ["small", "medium", "large"];

export type HomeCardShape = Pick<HomeCard, "id" | "defaultSize" | "allowedSizes">;

export function allowedHomeCardSizes(card: HomeCardShape): HomeCardSize[] {
  const allowed = card.allowedSizes?.filter((size) => sizes.includes(size)) ?? sizes;
  return allowed.length ? allowed : [card.defaultSize];
}

function normalizeCardSize(card: HomeCardShape, size: HomeCardSize): HomeCardSize {
  const allowed = allowedHomeCardSizes(card);
  return allowed.includes(size)
    ? size
    : allowed.includes(card.defaultSize)
      ? card.defaultSize
      : allowed[0];
}

export function defaultHomeLayout(cards: HomeCardShape[]): HomeLayout {
  return {
    version: 1,
    cards: cards.map((card) => ({
      id: card.id,
      visible: true,
      size: normalizeCardSize(card, card.defaultSize),
    })),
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

export function normalizeHomeLayout<T extends HomeCardShape>(raw: unknown, cards: T[]): HomeLayout {
  const fallback = defaultHomeLayout(cards);
  if (typeof raw !== "object" || raw === null || (raw as HomeLayout).version !== 1) return fallback;
  const known = new Map(cards.map((card) => [card.id, card]));
  const entries: HomeLayoutEntry[] = [];
  const seen = new Set<string>();
  if (Array.isArray((raw as HomeLayout).cards)) {
    for (const entry of (raw as HomeLayout).cards) {
      if (!validEntry(entry) || !known.has(entry.id) || seen.has(entry.id)) continue;
      const card = known.get(entry.id);
      if (!card) continue;
      entries.push({ ...entry, size: normalizeCardSize(card, entry.size) });
      seen.add(entry.id);
    }
  }
  return {
    version: 1,
    cards: [
      ...entries,
      ...cards
        .filter((card) => !seen.has(card.id))
        .map((card) => ({
          id: card.id,
          visible: true,
          size: normalizeCardSize(card, card.defaultSize),
        })),
    ],
  };
}

/** 骨架只用于展示，不参与布局保存、编辑和自动化控制。 */
export function pendingHomeLayout(
  preferences: unknown,
  assets: HomeCardShape[] | undefined,
  plugins: HomeCardShape[] | undefined,
) {
  const platform =
    assets ??
    ["secrets", "projects", "domains", "servers"].map((page) => ({
      id: `asset.${page}`,
      defaultSize: "small" as const,
    }));
  const layout = normalizeHomeLayout(preferences, [...platform, ...(plugins ?? [])]);
  if (plugins) return layout;
  const pending = keepInactivePreferences(layout, preferences);
  if (!pending.cards.some((entry) => entry.id.startsWith("plugin."))) {
    pending.cards.push({ id: "pending", size: "large", visible: true });
  }
  return pending;
}

/** 拖拽和键盘移动都按当前可见位置排序，隐藏项保留原来的槽位。 */
export function moveHomeCard(layout: HomeLayout, sourceId: string, targetId: string): HomeLayout {
  if (sourceId === targetId) return layout;
  const visible = layout.cards.filter((entry) => entry.visible);
  const source = visible.findIndex((entry) => entry.id === sourceId);
  const target = visible.findIndex((entry) => entry.id === targetId);
  if (source < 0 || target < 0) return layout;
  const [moved] = visible.splice(source, 1);
  visible.splice(target, 0, moved);
  let index = 0;
  return {
    ...layout,
    cards: layout.cards.map((entry) => (entry.visible ? visible[index++] : entry)),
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

// 编辑现有卡片时保留缺失或停用插件的槽位，重装后按新版尺寸约束恢复。
export function keepInactivePreferences(layout: HomeLayout, raw: unknown): HomeLayout {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("version" in raw) ||
    raw.version !== 1 ||
    !("cards" in raw) ||
    !Array.isArray(raw.cards)
  )
    return layout;
  const entries = [...layout.cards];
  const seen = new Set(entries.map((entry) => entry.id));
  raw.cards.forEach((entry, index) => {
    if (validEntry(entry) && entry.id.startsWith("plugin.") && !seen.has(entry.id)) {
      entries.splice(index, 0, entry);
      seen.add(entry.id);
    }
  });
  return { version: 1, cards: entries };
}
export function persistHomeLayout(layout: HomeLayout) {
  const value = JSON.stringify(keepInactivePreferences(layout, readHomeLayout()));
  try {
    window.localStorage.setItem(HOME_LAYOUT_KEY, value);
  } catch {
    // 禁用站点存储时，桌面偏好仍会尝试保存。
  }
  void saveDesktopPreference(HOME_LAYOUT_KEY, value);
}
