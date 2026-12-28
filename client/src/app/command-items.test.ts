import { describe, expect, it } from "vitest";
import type { Project, Server } from "@/contracts/types";
import { buildCommandGroups } from "./command-items";

const labels = { pages: "页面", projects: "项目", servers: "服务器" };
const project: Project = {
  id: "p1",
  name: "示例项目",
  description: "演示用项目",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const server: Server = {
  id: "s1",
  name: "示例服务器",
  publicHost: "192.0.2.8",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("命令面板条目", () => {
  it("按页面、项目、服务器三组构建并保留稳定标识", () => {
    const groups = buildCommandGroups({
      pages: [
        { id: "home", title: "首页", icon: "home", path: "/" },
        { id: "projects", title: "项目与应用", icon: "folder", path: "/projects" },
      ],
      projects: [project],
      servers: [server],
      labels,
    });

    expect(groups.map((group) => group.id)).toEqual(["pages", "projects", "servers"]);
    expect(groups[0]?.items[0]).toMatchObject({
      id: "page:home",
      title: "首页",
      metadata: "/",
      destination: { kind: "page", id: "home" },
    });
    expect(groups[1]?.items[0]).toMatchObject({
      id: "project:p1",
      title: "示例项目",
      description: "演示用项目",
      destination: { kind: "project", id: "p1" },
    });
    expect(groups[2]?.items[0]).toMatchObject({
      id: "server:s1",
      description: "192.0.2.8",
      destination: { kind: "server", id: "s1" },
    });
  });

  it("没有数据的分组不渲染", () => {
    const groups = buildCommandGroups({
      pages: [{ id: "settings", title: "设置", icon: "settings", path: "/settings" }],
      projects: [],
      servers: [],
      labels,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.id).toBe("pages");
  });

  it("项目缺少说明时不下发空描述，关键词仍可匹配 ID", () => {
    const groups = buildCommandGroups({
      pages: [],
      projects: [{ ...project, id: "p2", name: "无说明项目", description: undefined }],
      servers: [],
      labels,
    });
    expect(groups[0]?.items[0]?.description).toBeUndefined();
    expect(groups[0]?.items[0]?.keywords).toContain("p2");
  });
});
