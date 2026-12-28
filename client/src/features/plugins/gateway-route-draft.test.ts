import { describe, expect, it } from "vitest";
import type { GatewayRouteConfig } from "@/contracts/gateway";
import { entryChoice, forwardingTargets, trafficShare, validPaths } from "./gateway-route-draft";

const route: GatewayRouteConfig = {
  id: "route",
  applicationId: "app",
  applicationName: "商城",
  name: "商品",
  status: "active",
  domainIds: ["d"],
  rules: [{ path: "/api", pathHandling: "strip_prefix" }],
  upstreams: [
    { id: "one", name: "主站", protocol: "http", address: "192.0.2.5", port: 80, weight: 3 },
  ],
};
const prefill = {
  applicationId: "app",
  applicationName: "商城",
  upstreams: [
    { ...route.upstreams[0], port: 8080, name: "web", weight: 1 },
    { ...route.upstreams[0], id: "two", address: "192.0.2.8", weight: 1 },
  ],
};
describe("网关入口草稿", () => {
  it("再次填入只替换同应用的目标，保留权重和自定名称，不改原入口", () => {
    const result = entryChoice([route, { ...route, applicationId: "other" }], prefill);
    expect(result.route).toBe(route);
    const targets = forwardingTargets(result.route, prefill) ?? [];
    expect(targets[0]).toEqual({ ...route.upstreams[0], port: 8080 });
    expect(trafficShare(targets[0], targets)).toBe("75%");
    expect(route.upstreams[0].port).toBe(80);
    expect(forwardingTargets(route)).toEqual(route.upstreams);
  });
  it("同应用多个入口或入口正在发布时不默认覆盖", () => {
    expect(entryChoice([route, { ...route, id: "second" }], prefill).route).toBeUndefined();
    expect(entryChoice([{ ...route, status: "pending" }], prefill).route).toBeUndefined();
  });
  it("支持多条路径并拦截重复、非法及预留路径", () => {
    expect(validPaths(["/", "/catalog", "/news"])).toBe(true);
    for (const path of [
      "/",
      "no",
      "/foo#bar",
      "/?test",
      "/%z",
      "/.well-known/acme-challenge/example",
    ])
      expect(validPaths(["/", path])).toBe(false);
  });
});
