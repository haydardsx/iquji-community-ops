import { describe, expect, it, vi } from "vitest";
import {
  pluginHomeCardSchema,
  pluginHomeCardSummarySchema,
  pluginHomeCardsSchema,
} from "@/contracts/plugins";
import { fetchPluginHomeCards, fetchPluginInstances } from "@/features/plugins/api";
import { fetchAssetHomeCards, fetchExtensionHomeCards } from "./home-card-registry";

vi.mock("@/features/projects/api", () => ({
  fetchProjects: vi.fn(async () => ({
    items: [
      { id: "project-1", name: "基础服务", applicationIds: ["a", "b"] },
      { id: "project-2", name: "空项目", applicationIds: [] },
    ],
  })),
}));
vi.mock("@/features/servers/api", () => ({
  fetchServerAssets: vi.fn(async () => ({
    items: [{ id: "server-1", name: "示例服务器", status: "idle" }],
  })),
}));
vi.mock("@/features/secrets/api", () => ({
  fetchSecretAssets: vi.fn(async () => ({
    items: Array.from({ length: 6 }, (_, index) => ({
      id: `key-${index}`,
      name: `部署密钥 ${index}`,
      materialStatus: index ? "available" : "pending",
      updatedAt: `2026-01-0${index + 1}T00:00:00Z`,
    })),
  })),
}));
vi.mock("@/features/domains/api", () => ({
  fetchDomainAssets: vi.fn(async () => ({
    items: [
      { id: "domain-1", name: "ops.example.com", certificateId: "cert" },
      { id: "domain-2", name: "www.example.com" },
    ],
  })),
}));
vi.mock("@/features/plugins/api", () => ({
  fetchPluginInstances: vi.fn(async () => ({
    items: [
      {
        packageId: "example@1.0.0",
        pluginId: "example",
        status: "running",
        permissions: ["summary.read"],
      },
    ],
  })),
  fetchPluginPackages: vi.fn(async () => ({
    items: [
      {
        id: "unused@1.0.0",
        builtin: false,
        manifest: {
          id: "unused",
          actions: [{ id: "status", permission: "summary.read", readOnly: true }],
          homeCards: [{ id: "summary", action: "status", title: "未安装", defaultSize: "small" }],
        },
      },
      {
        id: "example@1.0.0",
        builtin: false,
        manifest: {
          id: "example",
          actions: [{ id: "status", permission: "summary.read", readOnly: true }],
          homeCards: [
            {
              id: "summary",
              action: "status",
              title: "示例",
              defaultSize: "large",
              allowedSizes: ["large"],
            },
          ],
        },
      },
    ],
  })),
  fetchPluginHomeCards: vi.fn(async () => ({
    items: [
      {
        id: "plugin.example.summary",
        owner: "plugin",
        pluginId: "example",
        title: "示例插件",
        defaultSize: "small",
        status: "ready",
        visual: { kind: "bars", points: [0, 2, 2, 4] },
        items: [{ id: "item-1", label: "示例条目" }],
      },
      {
        id: "plugin.example.details",
        owner: "plugin",
        pluginId: "example",
        title: "示例插件详情",
        resources: [
          {
            serverId: "server-2",
            serverName: "第二台",
            agentStatus: "online",
            sampleStatus: "fresh",
            networkSentBytes: 37,
          },
        ],
        defaultSize: "medium",
        status: "warning",
        items: [],
      },
      {
        id: "plugin.iquops-health.summary",
        owner: "plugin",
        pluginId: "iquops-health",
        title: "服务器健康",
        resources: [
          {
            serverId: "server-1",
            serverName: "示例服务器",
            agentStatus: "online",
            sampleStatus: "fresh",
            cpuPercent: 0,
          },
        ],
        defaultSize: "large",
        allowedSizes: ["large"],
        status: "ready",
        items: [],
      },
      {
        id: "plugin.iquops-deploy.summary",
        owner: "plugin",
        pluginId: "iquops-deploy",
        title: "项目部署",
        defaultSize: "medium",
        status: "warning",
        visual: { kind: "sparkline", points: [1, 2, 0, 4, 0, 1, 2] },
        items: [
          {
            id: "deployment",
            label: "应用",
            secondary: "running",
            target: {
              page: "plugins",
              search: {
                pluginId: "iquops-deploy",
                deploymentId: "deployment",
                projectId: "project",
              },
            },
          },
        ],
      },
    ],
    total: 4,
  })),
}));

const t = (key: string) => key;

describe("首页卡片注册表", () => {
  it("插件摘要尚未返回时，资产卡能独立使用", async () => {
    const response = Promise.withResolvers<Awaited<ReturnType<typeof fetchPluginHomeCards>>>();
    vi.mocked(fetchPluginHomeCards).mockReturnValueOnce(response.promise);
    const pending = fetchExtensionHomeCards(t);
    const assets = await fetchAssetHomeCards(t);
    expect(assets.map((card) => card.owner)).toEqual(Array(4).fill("platform"));
    response.resolve({ items: [], total: 0 });
    expect(await pending).toHaveLength(0);
  });

  it("四类资产以实际总数作分母，列表只显示最近五项并保留详情目标", async () => {
    const cards = await fetchAssetHomeCards(t);
    const [secret, project, domain, server] = cards;
    expect(cards.slice(0, 4).every((card) => card.defaultSize === "small")).toBe(true);
    expect(secret.items).toHaveLength(5);
    expect(secret.items[0].target?.search).toEqual({ assetId: "key-5" });
    expect(secret.visual).toMatchObject({ value: 5, max: 6 });
    expect(secret.status).toBe("warning");
    expect(project.visual).toMatchObject({ kind: "bars", points: [2, 0] });
    expect(project.items[0].target?.search).toEqual({
      projectId: "project-1",
      projectView: "overview",
    });
    expect(domain.visual).toBeUndefined();
    expect(domain.items[0].secondary).toBeUndefined();
    expect(domain.items[0].target?.search).toEqual({ domainId: "domain-1" });
    expect(server.metric?.value).toBe("0/1");
    expect(server.items[0].target?.search).toEqual({ serverId: "server-1" });
  });

  it("只展示实际注册的插件摘要，保留图表、尺寸、状态和部署身份", async () => {
    const cards = [...(await fetchAssetHomeCards(t)), ...(await fetchExtensionHomeCards(t))];
    expect(cards.slice(4).map((card) => card.id)).toEqual([
      "plugin.iquops-health.summary",
      "plugin.iquops-deploy.summary",
      "plugin.example.summary",
      "plugin.example.details",
    ]);
    expect(cards[4].allowedSizes).toEqual(["large"]);
    expect(cards[4].resources?.[0].cpuPercent).toBe(0);
    expect(cards[5].visual).toMatchObject({ kind: "sparkline", points: [1, 2, 0, 4, 0, 1, 2] });
    expect(cards[5].items[0].target?.search?.deploymentId).toBe("deployment");
    expect(cards[6].visual).toEqual({ kind: "bars", points: [0, 2, 2, 4] });
    expect(cards[6].items[0].target).toEqual({ page: "plugins", search: { pluginId: "example" } });
    expect(cards[7].resources?.[0].networkSentBytes).toBe(37);
    expect(cards[7].status).toBe("warning");
  });

  it("摘要服务不可用时仍核对只读授权和恢复状态", async () => {
    for (const change of [{ permissions: [] }, { requiresReauthorization: true }]) {
      vi.mocked(fetchPluginHomeCards).mockRejectedValueOnce(new Error("unavailable"));
      const { items } = await fetchPluginInstances();
      vi.mocked(fetchPluginInstances).mockResolvedValueOnce({
        items: [{ ...items[0], ...change }],
        total: 1,
      });
      expect(await fetchExtensionHomeCards(t)).toHaveLength(0);
    }
  });
  it("摘要接口失败时保留资产和已安装插件声明，不混入未安装包或伪造计数", async () => {
    vi.mocked(fetchPluginHomeCards).mockRejectedValueOnce(new Error("unavailable"));
    const cards = [...(await fetchAssetHomeCards(t)), ...(await fetchExtensionHomeCards(t))];
    expect(cards).toHaveLength(5);
    expect(cards[4]).toMatchObject({
      id: "plugin.example.summary",
      status: "unavailable",
      allowedSizes: ["large"],
    });
    expect(cards[4].metric).toBeUndefined();
  });
});

describe("插件首页数据校验", () => {
  const declaration = {
    id: "summary",
    title: "示例",
    defaultSize: "large",
    allowedSizes: ["large"],
    action: "status",
  };
  const summary = {
    ...declaration,
    id: "plugin.example.summary",
    owner: "plugin",
    pluginId: "example",
    status: "ready",
    items: [],
  };
  it("单个坏摘要不会覆盖有效卡片或冒用资产及其他插件的目标", () => {
    const cards = pluginHomeCardsSchema.parse({
      items: [
        { ...summary, id: "asset.servers" },
        {
          ...summary,
          target: { page: "plugins", search: { pluginId: "example", drawer: "install" } },
        },
        { ...summary, items: [{ id: "", label: "示例" }] },
        { ...summary, visual: { kind: "bars", points: [-1] } },
        summary,
      ],
      total: 5,
    });
    expect(cards.items.map((item) => item.id)).toEqual(["plugin.example.summary"]);
  });
  it("组合资源数据校验范围并拒绝跨插件跳转", () => {
    const sample = {
      serverId: "demo",
      serverName: "主机",
      agentStatus: "online",
      sampleStatus: "fresh",
      cpuPercent: 0,
    };
    expect(pluginHomeCardSummarySchema.safeParse({ ...summary, resources: [sample] }).success).toBe(
      true,
    );
    const bound = pluginHomeCardSummarySchema.parse({
      ...summary,
      resources: [{ ...sample, instanceId: "service" }],
    });
    expect(bound.resources?.[0].instanceId).toBe("service");
    for (const row of [
      { ...sample, instanceId: "" },
      { ...sample, cpuPercent: 101 },
      { ...sample, networkSentBytes: -1 },
      { ...sample, secretRef: "private" },
    ]) {
      expect(pluginHomeCardSummarySchema.safeParse({ ...summary, resources: [row] }).success).toBe(
        false,
      );
    }
    expect(
      pluginHomeCardSummarySchema.safeParse({
        ...summary,
        target: { page: "plugins", search: { pluginId: "another" } },
      }).success,
    ).toBe(false);
  });
  it("兼容无图表的旧摘要，限制尺寸且默认尺寸必须可选", () => {
    expect(pluginHomeCardSummarySchema.safeParse(summary).success).toBe(true);
    for (const sizes of [[], ["medium"], ["large", "large"], ["large", "wide"]]) {
      expect(pluginHomeCardSchema.safeParse({ ...declaration, allowedSizes: sizes }).success).toBe(
        false,
      );
      expect(
        pluginHomeCardSummarySchema.safeParse({ ...summary, allowedSizes: sizes }).success,
      ).toBe(false);
    }
  });
  it("拒绝空图表、无效分母、越界采样及超出条数限制的摘要", () => {
    for (const visual of [
      {},
      { kind: "progress", value: 1, max: 0 },
      { kind: "bars", points: [-1] },
      { kind: "sparkline", points: [0] },
      { kind: "bars", points: Array(25).fill(1) },
    ]) {
      expect(pluginHomeCardSummarySchema.safeParse({ ...summary, visual }).success).toBe(false);
    }
    expect(
      pluginHomeCardSummarySchema.safeParse({
        ...summary,
        items: Array(6).fill({ id: "one", label: "条目" }),
      }).success,
    ).toBe(false);
  });
});
