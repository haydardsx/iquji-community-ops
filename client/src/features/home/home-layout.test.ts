import { describe, expect, it, vi } from "vitest";
import type { HomeCard } from "./home-card-types";
import {
  defaultHomeLayout,
  keepInactivePreferences,
  moveHomeCard,
  normalizeHomeLayout,
  pendingHomeLayout,
} from "./home-layout";

vi.mock("@/shared/desktop/preferences", () => ({ saveDesktopPreference: vi.fn() }));

const cards: HomeCard[] = [
  {
    id: "asset.projects",
    owner: "platform",
    title: "项目",
    icon: "folder",
    defaultSize: "medium",
    status: "ready",
    items: [],
  },
  {
    id: "asset.servers",
    owner: "platform",
    title: "服务器",
    icon: "server",
    defaultSize: "large",
    status: "ready",
    items: [],
    allowedSizes: ["large"],
  },
];

describe("首页布局", () => {
  it("按卡片默认尺寸生成布局", () => {
    expect(defaultHomeLayout(cards)).toEqual({
      version: 1,
      cards: [
        { id: "asset.projects", visible: true, size: "medium" },
        { id: "asset.servers", visible: true, size: "large" },
      ],
    });
  });

  it("无效偏好回退并补充新卡片", () => {
    expect(normalizeHomeLayout({ version: 2, cards: [] }, cards)).toEqual(defaultHomeLayout(cards));
    expect(
      normalizeHomeLayout(
        {
          version: 1,
          cards: [
            { id: "unknown", visible: true, size: "small" },
            { id: "asset.projects", visible: false, size: "small" },
            { id: "asset.projects", visible: true, size: "large" },
            { id: "asset.servers", visible: true, size: "invalid" },
          ],
        },
        cards,
      ),
    ).toEqual({
      version: 1,
      cards: [
        { id: "asset.projects", visible: false, size: "small" },
        { id: "asset.servers", visible: true, size: "large" },
      ],
    });
  });

  it("固定尺寸卡片会把旧偏好归一化到允许尺寸", () => {
    expect(
      normalizeHomeLayout(
        {
          version: 1,
          cards: [
            { id: "asset.projects", visible: true, size: "small" },
            { id: "asset.servers", visible: true, size: "medium" },
          ],
        },
        cards,
      ).cards,
    ).toEqual([
      { id: "asset.projects", visible: true, size: "small" },
      { id: "asset.servers", visible: true, size: "large" },
    ]);
  });

  it("按可见槽位移动并保留隐藏卡和原尺寸，不在预览时修改布局", () => {
    const layout = defaultHomeLayout([cards[0], { ...cards[0], id: "asset.hidden" }, cards[1]]);
    layout.cards[1].visible = false;
    const preview = moveHomeCard(layout, "asset.projects", "asset.servers");
    expect(preview.cards).toEqual([layout.cards[2], layout.cards[1], layout.cards[0]]);
    expect(preview.cards[0].size).toBe("large");
    expect(layout.cards[0].id).toBe("asset.projects");
    expect(moveHomeCard(preview, "asset.projects", "asset.servers")).toEqual(layout);
    expect(moveHomeCard(layout, "asset.hidden", "asset.servers")).toBe(layout);
    expect(moveHomeCard(layout, "asset.projects", "missing")).toBe(layout);
  });
});

it("停用期间保存布局仍保留隐藏插件的顺序和尺寸", () => {
  const inactive = { id: "plugin.example.summary", visible: false, size: "small" };
  const next = keepInactivePreferences(defaultHomeLayout(cards), { version: 1, cards: [inactive] });
  expect(
    normalizeHomeLayout(next, [...cards, { ...cards[0], id: inactive.id, owner: "plugin" }])
      .cards[0],
  ).toEqual(inactive);
});

it("首次等待时按偏好保留插件位置和隐藏状态，加载后移除缺失项", () => {
  const custom = { id: "plugin.custom.summary", size: "medium", visible: true };
  const hidden = { ...custom, id: "plugin.hidden.summary", visible: false };
  const preferences = { version: 1, cards: [custom, ...defaultHomeLayout(cards).cards, hidden] };
  expect(pendingHomeLayout(preferences, cards, undefined)).toEqual(preferences);
  expect(pendingHomeLayout(preferences, cards, [])).toEqual(defaultHomeLayout(cards));
  expect(pendingHomeLayout(undefined, undefined, undefined).cards).toHaveLength(5);
  expect(
    pendingHomeLayout(undefined, undefined, [{ id: custom.id, defaultSize: "medium" }]).cards.at(
      -1,
    ),
  ).toEqual(custom);
});
