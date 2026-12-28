import { describe, expect, it } from "vitest";
import { resolveSelectedServer } from "./selection";

const servers = [{ id: "server_first" }, { id: "server_second" }];

describe("服务器工作区默认选择", () => {
  it("未指定目标时按列表顺序展示第一台，删除后顺延", () => {
    expect(resolveSelectedServer(servers)).toBe(servers[0]);
    expect(resolveSelectedServer(servers.slice(1))).toBe(servers[1]);
  });

  it("加载中或空列表不选择服务器", () => {
    expect(resolveSelectedServer(undefined)).toBeUndefined();
    expect(resolveSelectedServer([])).toBeUndefined();
  });

  it("显式链接与后续点击使用同一目标，刷新列表不改变选择", () => {
    expect(resolveSelectedServer(servers, "server_second")).toBe(servers[1]);
    expect(resolveSelectedServer([...servers].reverse(), "server_first")).toBe(servers[0]);
  });

  it("显式目标失效时不误选其他服务器", () => {
    expect(resolveSelectedServer(servers, "deleted")).toBeUndefined();
  });
});
