import { expect, it, vi } from "vitest";
import type { SecretAsset, Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { SecretAssetGrid } from "./SecretAssetGrid";

const asset: SecretAsset = {
  id: "asset-example",
  name: "示例部署密钥",
  assetType: "ssh_key",
  description: "用于示例主机连接",
  tagIds: ["tag-example"],
  materialStatus: "available",
  secretRef: "private-reference-must-not-render",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
};
const callbacks = { onOpen: vi.fn(), onRotate: vi.fn(), onDelete: vi.fn() };

it("凭据使用网格卡片，展示标签、材料状态和服务器摘要且不暴露引用", () => {
  const servers: Server[] = ["示例网关", "示例应用节点"].map((name, index) => ({
    id: `server-${index}`,
    name,
    publicHost: `192.0.2.${index + 1}`,
    secretAssetIds: [asset.id],
    createdAt: "",
    updatedAt: "",
  }));
  const html = renderToStaticMarkup(
    <SecretAssetGrid
      assets={[asset]}
      tags={[{ id: "tag-example", name: "示例站点", createdAt: "", updatedAt: "" }]}
      servers={servers}
      loading={false}
      filtered={false}
      {...callbacks}
    />,
  );
  expect(html).toContain('class="ops-secret-grid"');
  expect(html).toContain('class="ops-secret-card"');
  expect(html).toContain("示例部署密钥");
  expect(html).toContain("用于示例主机连接");
  expect(html).toContain("示例站点");
  expect(html).toContain("材料就绪");
  expect(html).toContain("示例网关");
  expect(html).toContain("+1");
  expect(html).toMatch(/dateTime="2026-01-02T00:00:00Z"/i);
  expect(html).not.toContain("private-reference-must-not-render");
  expect(html).not.toContain("<table");
});

it("未绑定和缺失材料沿用真实状态，无匹配与加载状态分别展示", () => {
  const props = { tags: [], servers: [], filtered: false, ...callbacks };
  const html = renderToStaticMarkup(
    <SecretAssetGrid
      {...props}
      loading={false}
      assets={[{ ...asset, materialStatus: "missing" }]}
    />,
  );
  expect(html).toContain("未绑定服务器");
  expect(html).toContain("材料缺失");
  expect(html).toContain('data-tone="warning"');
  expect(html).not.toContain("Invalid Date");
  const empty = renderToStaticMarkup(
    <SecretAssetGrid {...props} loading={false} filtered assets={[]} />,
  );
  expect(empty).toContain("没有搜索结果");
  const loading = renderToStaticMarkup(<SecretAssetGrid {...props} loading assets={[]} />);
  expect(loading).toContain("正在读取凭据");
  expect(loading).not.toContain("暂无凭据资产");
});
