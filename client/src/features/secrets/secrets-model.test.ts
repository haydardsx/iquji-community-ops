import { describe, expect, it } from "vitest";
import type { SecretAsset, Server } from "@/contracts/types";
import {
  bindableSshAssets,
  describeDeleteImpact,
  filterByQuery,
  linkedServers,
} from "./secrets-model";

const asset = (patch: Partial<SecretAsset>): SecretAsset => ({
  id: "asset_1",
  assetType: "ssh_key",
  name: "部署密钥",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...patch,
});

const servers: Server[] = [
  {
    id: "srv_1",
    name: "gateway",
    publicHost: "203.0.113.1",
    secretAssetIds: ["asset_1"],
    createdAt: "",
    updatedAt: "",
  },
  { id: "srv_2", name: "worker", publicHost: "203.0.113.2", createdAt: "", updatedAt: "" },
];

describe("凭据模型", () => {
  it("未执行或缺失的新凭据不能绑定，已有绑定仍展示以便解除", () => {
    expect(
      bindableSshAssets(
        [
          asset({ id: "pending", materialStatus: "pending" }),
          asset({ id: "available", materialStatus: "available" }),
          asset({ id: "missing", materialStatus: "missing" }),
          asset({ id: "bound-missing", materialStatus: "missing" }),
          asset({ id: "bound-pending", materialStatus: "pending" }),
        ],
        ["bound-missing", "bound-pending"],
      ).map((item) => item.id),
    ).toEqual(["available", "bound-missing", "bound-pending"]);
  });
  it("按服务器绑定关系反查关联主机", () => {
    expect(linkedServers("asset_1", servers)).toEqual(["gateway"]);
    expect(linkedServers("asset_missing", servers)).toEqual([]);
  });

  it("按关键字和关联服务器过滤", () => {
    const items = [
      asset({ id: "asset_1", assetType: "ssh_key", name: "部署密钥" }),
      asset({ id: "asset_2", assetType: "git_token", name: "GitHub", description: "私有仓库" }),
    ];
    expect(filterByQuery(items, "私有", servers).map((item) => item.id)).toEqual(["asset_2"]);
    expect(filterByQuery(items, "gateway", servers).map((item) => item.id)).toEqual(["asset_1"]);
    expect(filterByQuery(items, "  ", servers)).toHaveLength(2);
  });

  it("只把 SSH 私钥列为可绑定凭据", () => {
    const items = [
      asset({
        id: "a1",
        assetType: "secret",
        materialKind: "ssh_private_key",
        materialStatus: "available",
      }),
      asset({ id: "a2", assetType: "secret", materialKind: "text", materialStatus: "available" }),
    ];
    expect(bindableSshAssets(items).map((item) => item.id)).toEqual(["a1"]);
  });

  it("删除文案区分级联、阻断与无引用", () => {
    const empty = describeDeleteImpact(
      {
        usage: { servers: [], gitApplications: [], applicationVariables: [] },
        blocked: false,
      },
      "部署密钥",
    );
    expect(empty).toContain("没有服务器、Git 认证或环境配置引用该凭据");

    const cascade = describeDeleteImpact(
      {
        usage: {
          servers: ["gateway"],
          gitApplications: ["API"],
          applicationVariables: [],
        },
        blocked: false,
      },
      "部署密钥",
    );
    expect(cascade).toContain("将从 1 台服务器解绑：gateway");
    expect(cascade).toContain("将清除 1 个应用的 Git 认证：API");

    const blocked = describeDeleteImpact(
      {
        usage: {
          servers: [],
          gitApplications: [],
          applicationVariables: ["DB_PASSWORD"],
        },
        blocked: true,
      },
      "部署密钥",
    );
    expect(blocked).toContain("仍被运行配置引用");
    expect(blocked).toContain("DB_PASSWORD");
  });
});
