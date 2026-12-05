import { describe, expect, it } from "vitest";
import type { GatewayHealth } from "@/contracts/gateway";
import {
  type GatewayRoute,
  gatewayConsumerLocation,
  gatewayConsumerRouteState,
  gatewayConsumerRoutes,
} from "./gateway-consumer-routes";

const route: GatewayRoute = {
  id: "route_one",
  applicationId: "jenkins_build_server",
  revision: "revision_one",
  domains: [{ name: "build.example.com", tls: true }],
  rules: [{ path: "/", pathHandling: "preserve" }],
  httpsOnly: true,
  targets: [
    {
      id: "task_one",
      slotKey: "web",
      generation: "v1",
      address: "192.0.2.10",
      port: 8080,
      weight: 1,
      state: "active",
      health: { path: "/ready", statusCodes: [200] },
    },
  ],
};
const healthy = { healthy: true, successes: 2, failures: 0, observedAt: "2026-01-01T00:00:00Z" };

describe("网关消费方路由", () => {
  it("按已核实的归属排除网关路由，保留无法识别的路由而不猜测前缀", () => {
    const gateway: GatewayHealth = {
      serverId: "server_one",
      checkedAt: "2026-01-01T00:00:00Z",
      status: {
        driver: "traefik",
        applications: {},
        targets: {},
        routes: {
          unknown: route,
          gateway: {
            ...route,
            id: "application_route",
            consumer: {
              pluginId: "iquops-tinyslb",
              kind: "application-route",
              resourceId: "application_one",
            },
          },
          jenkins: {
            ...route,
            id: "jenkins_route",
            consumer: {
              pluginId: "iquops-deploy",
              kind: "jenkins-access",
              resourceId: "server_build",
            },
          },
        },
      },
    };
    expect(gatewayConsumerRoutes(gateway).map(({ id }) => id)).toEqual([
      "route_one",
      "jenkins_route",
    ]);
    expect(gatewayConsumerLocation(route.consumer)).toBeUndefined();
    expect(gatewayConsumerRoutes()).toEqual([]);
  });

  it("Jenkins 精确定位构建服务器入口，隧道精确定位实际隧道", () => {
    expect(
      gatewayConsumerLocation({
        pluginId: "iquops-deploy",
        kind: "jenkins-access",
        resourceId: "server_build",
      }),
    ).toEqual({
      pluginId: "iquops-deploy",
      drawer: "install",
      serverId: "server_build",
      section: "jenkins-access",
    });
    for (const kind of ["tunnel-control", "tunnel-mapping"]) {
      expect(
        gatewayConsumerLocation({ pluginId: "iquops-frps", kind, resourceId: "tunnel_one" }),
      ).toEqual({
        pluginId: "iquops-frps",
        tab: "tunnels",
        tunnelId: "tunnel_one",
      });
    }
    expect(
      gatewayConsumerLocation({
        pluginId: "external",
        kind: "jenkins-access",
        resourceId: "server_build",
      }),
    ).toBeUndefined();
    expect(
      gatewayConsumerLocation({
        pluginId: "iquops-deploy",
        kind: "unknown",
        resourceId: "server_build",
      }),
    ).toBeUndefined();
  });

  it("区分无接流目标、待探测、部分可用及全部失败，摘流目标不影响健康", () => {
    const target = route.targets[0];
    if (!target) throw new Error("测试缺少后端目标");
    const state = (targets: GatewayRoute["targets"]) =>
      gatewayConsumerRouteState({ ...route, targets }).key;
    expect(state([])).toBe("gatewayConsumers.noBackends");
    expect(state([target])).toBe("gatewayConsumers.pending");
    expect(state([{ ...target, observation: healthy }])).toBe("gatewayConsumers.ready");
    expect(state([{ ...target, observation: healthy }, target])).toBe("gatewayConsumers.partial");
    expect(state([{ ...target, observation: { ...healthy, healthy: false } }])).toBe(
      "gatewayConsumers.unavailable",
    );
    expect(
      state([
        { ...target, observation: healthy },
        { ...target, state: "draining" },
        { ...target, weight: 0 },
      ]),
    ).toBe("gatewayConsumers.ready");
  });
});
