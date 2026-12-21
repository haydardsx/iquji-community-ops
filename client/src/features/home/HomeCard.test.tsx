import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { HomeCard } from "./HomeCard";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

describe("首页卡片状态", () => {
  it("以标准徽标显示状态文字", () => {
    const markup = renderToStaticMarkup(
      <HomeCard
        card={{
          id: "asset.servers",
          owner: "platform",
          title: "服务器",
          icon: "server",
          defaultSize: "medium",
          status: "ready",
          items: [],
        }}
        size="medium"
      />,
    );

    expect(markup).not.toContain('data-variant="dot"');
    expect(markup).toContain("正常");
  });
});
