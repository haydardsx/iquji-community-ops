import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { HomeCard } from "./HomeCard";
import { HomeLayoutEditor } from "./HomeLayoutEditor";
import { HomeResources } from "./HomeResources";
import type { HomeCard as HomeCardModel } from "./home-card-types";
import { defaultHomeLayout } from "./home-layout";

vi.mock("@/shared/desktop/preferences", () => ({ saveDesktopPreference: vi.fn() }));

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

  it("渲染平台统一的进度视觉摘要", () => {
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
          visual: { kind: "progress", value: 3, max: 4, label: "在线" },
        }}
        size="medium"
      />,
    );
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="3"');
    expect(markup).toContain('aria-valuemax="4"');
    expect(markup).toContain("75%");
    expect(markup).toContain("在线");
  });
});

const card: HomeCardModel = {
  title: "示例",
  id: "plugin.example.summary",
  pluginId: "example",
  owner: "plugin",
  icon: "activity",
  defaultSize: "medium",
  status: "ready",
  items: [],
};

describe("首页布局编辑", () => {
  it("在原有网格中区分固定尺寸、可选尺寸和隐藏卡片", () => {
    const cards: HomeCardModel[] = [
      card,
      { ...card, id: "fixed", title: "服务器健康", defaultSize: "large", allowedSizes: ["large"] },
      { ...card, id: "hidden", title: "域名" },
    ];
    const layout = defaultHomeLayout(cards);
    layout.cards[2].visible = false;
    const html = renderToStaticMarkup(
      <HomeLayoutEditor
        cards={cards}
        layout={layout}
        onChange={vi.fn()}
        onFinish={vi.fn()}
        onSize={vi.fn()}
        onVisible={vi.fn()}
      />,
    );
    expect(html).toContain("ops-home-grid--editing");
    expect(html).toContain("示例的尺寸");
    expect(html).toContain('data-ops-guide-control="home.card.plugin.example.summary.size"');
    expect(html).toContain('data-ops-guide-control="home.card.plugin.example.summary.visible"');
    expect(html).toContain('data-ops-guide-control="home.card.hidden.visible"');
    expect(html).not.toContain('data-ops-guide-control="home.card.fixed.size"');
    expect(html).toContain("仅限大卡");
    expect(html).not.toContain("服务器健康的尺寸");
    expect(html).toContain("显示卡片 域名");
    expect(html).not.toContain('data-home-card="hidden"');
  });
});

describe("插件图表与数据", () => {
  it("柱状图不为零值虚构高度，重复数值能按原顺序绘制", () => {
    const html = renderToStaticMarkup(
      <HomeCard
        size="medium"
        card={{ ...card, visual: { kind: "bars", points: [0, 2, 2, 5], max: 4 } }}
      />,
    );
    expect(html).toContain("height:0%");
    expect(html.match(/height:50%/g)).toHaveLength(2);
    expect(html).toContain("height:100%");
    expect(html).toContain("0, 2, 2, 5");
  });
  it("折线按实际小数范围缩放，常数序列在中央显示", () => {
    const render = (points: number[]) =>
      renderToStaticMarkup(
        <HomeCard size="small" card={{ ...card, visual: { kind: "sparkline", points } }} />,
      );
    expect(render([-0.5, -0.25, 0])).toContain('points="0,32 90,16 180,0"');
    expect(render([3, 3])).toContain('points="0,16 180,16"');
  });
  it("有摘要但没有列表时保留摘要", () => {
    const html = renderToStaticMarkup(
      <HomeCard size="small" card={{ ...card, summary: "已完成今日检查" }} />,
    );
    expect(html).toContain("已完成今日检查");
    expect(html).not.toContain("暂无重点条目");
  });
  it("长镜像值与跳转操作并排显示，复制按钮不嵌套", () => {
    const image = `registry.example.com/mail@sha256:${"a".repeat(64)}`;
    const html = renderToStaticMarkup(
      <HomeCard
        size="medium"
        card={{ ...card, items: [{ id: "sample", label: image, target: { page: "plugins" } }] }}
      />,
    );
    expect(html).toContain("ops-record-snippet__copy-btn");
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*<button/);
  });
});

describe("资源使用大卡", () => {
  const server = {
    serverId: "example",
    serverName: "主机 A",
    agentStatus: "online",
    sampleStatus: "fresh" as const,
    alerts: [],
    cpuPercent: 0,
    memoryPercent: 60,
    diskPercent: 19,
    networkReceivedBytes: 0,
    networkSentBytes: 1024,
  };
  it("按主机展示资源与网络流量，真实零值可辨认", () => {
    const html = renderToStaticMarkup(<HomeResources servers={[server]} />);
    expect(html).toContain("主机 A");
    expect(html).toContain("60%");
    expect(html).toContain("0 B");
    expect(html).toContain("1.0 KB");
  });
  it("过期或离线样本不绘制旧读数", () => {
    for (const sample of [
      { ...server, sampleStatus: "stale" as const },
      { ...server, agentStatus: "offline" },
    ]) {
      const html = renderToStaticMarkup(<HomeResources servers={[sample]} />);
      expect(html).not.toContain("60%");
      expect(html).not.toContain("1.0 KB");
      expect(html).toContain("—");
    }
  });
});
