import { expect, it } from "vitest";
import type { GatewayHealth } from "@/contracts/gateway";
import { gatewayTargetSummary } from "./gateway-target-summary";

it("按完整探测身份去重，同一任务的端口和策略各自计数，未知健康不计成功", () => {
  const target = {
    id: "task_one",
    slotKey: "web",
    generation: "v1",
    address: "192.0.2.10",
    port: 80,
    weight: 1,
    state: "active",
    health: { path: "/ready", statusCodes: [200] },
    observation: { healthy: true, successes: 2, failures: 0, observedAt: "2026-01-01T00:00:00Z" },
  };
  const route = {
    id: "route_one",
    applicationId: "app_one",
    revision: "revision_one",
    domains: [],
    rules: [],
    targets: [target],
    httpsOnly: false,
  };
  const gateway: GatewayHealth = {
    serverId: "server_one",
    checkedAt: "2026-01-01T00:00:00Z",
    status: {
      driver: "traefik",
      applications: {},
      targets: {},
      routes: {
        first: route,
        repeated: { ...route, id: "route_two" },
        port: { ...route, targets: [{ ...target, port: 8080, observation: undefined }] },
        policy: {
          ...route,
          targets: [{ ...target, health: { path: "/health", statusCodes: [204] } }],
        },
        protocol: {
          ...route,
          targets: [{ ...target, health: { ...target.health, protocol: "tcp" } }],
        },
        application: {
          ...route,
          applicationId: "app_two",
          targets: [{ ...target, observation: { ...target.observation, healthy: false } }],
        },
      },
    },
  };
  expect(gatewayTargetSummary(gateway)).toEqual({ total: 5, healthy: 3 });
  expect(gatewayTargetSummary()).toEqual({ total: 0, healthy: 0 });
});
