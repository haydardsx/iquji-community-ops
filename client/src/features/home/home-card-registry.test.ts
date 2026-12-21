import { describe, expect, it, vi } from "vitest";
import { fetchHomeCards } from "./home-card-registry";

vi.mock("@/features/projects/api", () => ({
  fetchProjects: vi.fn(async () => ({
    items: [{ id: "project-1", name: "基础服务" }],
  })),
}));
vi.mock("@/features/servers/api", () => ({
  fetchServers: vi.fn(async () => ({
    items: [{ id: "server-1", name: "示例服务器", status: "online" }],
  })),
}));
vi.mock("@/features/secrets/api", () => ({
  fetchSecretAssets: vi.fn(async () => ({
    items: [{ id: "secret-1", name: "部署密钥", assetType: "ssh_key" }],
  })),
}));
vi.mock("@/features/domains/api", () => ({
  fetchDomains: vi.fn(async () => ({ items: [{ id: "domain-1", name: "ops.example.com" }] })),
}));
vi.mock("@/features/monitoring/api", () => ({
  fetchMonitoringProjects: vi.fn(async () => ({ items: [] })),
  fetchMonitoringServers: vi.fn(async () => ({ items: [] })),
}));
vi.mock("@/features/tunnels/api", () => ({ fetchTunnels: vi.fn(async () => ({ items: [] })) }));
vi.mock("@/features/plugins/api", () => ({
  fetchPluginInstances: vi.fn(async () => ({ items: [] })),
  fetchPluginPackages: vi.fn(async () => ({ items: [] })),
  fetchPluginHomeCards: vi.fn(async () => ({
    items: [
      {
        id: "plugin.example.summary",
        pluginId: "example",
        title: "示例插件",
        defaultSize: "small",
        status: "ready",
        items: [],
      },
      {
        id: "plugin.example.details",
        pluginId: "example",
        title: "示例插件详情",
        defaultSize: "medium",
        status: "warning",
        items: [],
      },
    ],
    total: 1,
  })),
}));

const t = (key: string) => key;

describe("首页卡片注册表", () => {
  it("包含四类资产卡和插件摘要，条目限制为五条", async () => {
    const cards = await fetchHomeCards(t);
    expect(cards.map((card) => card.id)).toEqual([
      "asset.secrets",
      "asset.projects",
      "asset.domains",
      "asset.servers",
      "plugin.iquops-deploy.summary",
      "plugin.iquops-health.summary",
      "plugin.iquops-tinyslb.summary",
      "plugin.iquops-cert.summary",
      "plugin.iquops-frps.summary",
      "plugin.example.summary",
      "plugin.example.details",
    ]);
    expect(cards.find((card) => card.id === "plugin.example.summary")?.owner).toBe("plugin");
    expect(cards.find((card) => card.id === "asset.servers")?.metric?.value).toBe("1/1");
    expect(cards.find((card) => card.id === "asset.secrets")?.items[0]?.label).toBe("部署密钥");
  });
});
