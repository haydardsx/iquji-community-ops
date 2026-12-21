import { describe, expect, it, vi } from "vitest";
import type { HomeCard } from "./home-card-types";
import { defaultHomeLayout, normalizeHomeLayout } from "./home-layout";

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
});
