import { expect, it } from "vitest";
import type { ApplicationRuntime } from "@/contracts/types";
import { verifiedGatewayTargets } from "./gateway-prefill";

it.each(["docker", "swarm"] as const)("只预填 %s 运行中通过探测的发布端口", (runtimeKind) => {
  const ready = {
    name: "web",
    protocol: "http" as const,
    containerPort: 80,
    publishedHost: "192.0.2.4",
    publishedPort: 8080,
    publishedVerified: true,
  };
  const runtime: ApplicationRuntime = {
    runtimeKind,
    status: "running",
    availability: "available",
    checkedAt: "",
    services: [
      {
        serviceSlotKey: "web",
        serviceId: "web",
        serviceName: "web",
        serverId: "s",
        expectedReplicas: 1,
        desiredReplicas: 1,
        runningReplicas: 1,
        tasks: [],
        ports: [
          ready,
          { ...ready, publishedVerified: false },
          { ...ready, publishedPort: undefined },
          { ...ready, protocol: "tcp" },
        ],
      },
    ],
  };
  expect(verifiedGatewayTargets(runtime)).toMatchObject([{ address: "192.0.2.4", port: 8080 }]);
  expect(verifiedGatewayTargets(runtime, "web")).toMatchObject([
    { address: "192.0.2.4", port: 8080 },
  ]);
  expect(verifiedGatewayTargets(runtime, "other-service")).toEqual([]);
  expect(verifiedGatewayTargets({ ...runtime, status: "stopped" })).toEqual([]);
});
