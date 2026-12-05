import { describe, expect, it } from "vitest";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { applicationFormSchema, configPayload, formValues } from "./model";

const config: ApplicationDeploymentConfig = {
  deploymentManagerServerId: "manager",
  sourceConfig: { provider: "image", image: "example/service:1" },
  swarmRuntime: {
    ports: [{ name: "web", protocol: "http", targetPort: 3000, publishedPort: 8080 }],
    services: [{ slotKey: "main", serviceName: "example", serverId: "worker" }],
  },
};

describe("应用访问入口", () => {
  it("无端口服务的保存不会生成默认 HTTP 入口", () => {
    const input = { ...config, swarmRuntime: { ...config.swarmRuntime, ports: [] } };
    const saved = configPayload(applicationFormSchema.parse(formValues(input)), input);
    expect(saved.swarmRuntime?.ports).toEqual([]);
    expect(saved.swarmRuntime?.containerPort).toBeUndefined();
    expect(saved.swarmRuntime?.publishedPort).toBeUndefined();
  });
  it("应用保存不携带由 Tiny SLB 管理的网关和公开映射", () => {
    const old = {
      ...config,
      swarmRuntime: {
        stackName: "old",
        containerPort: 80,
        publishedPort: 8000,
        services: [
          { slotKey: "web", serviceName: "web-1", publishedPort: 8100 },
          { slotKey: "admin", serviceName: "web-2", publishedPort: 8200 },
        ],
      },
    };
    const form = formValues(old);
    form.services[1].publishedPort = 8300;
    const saved = configPayload(applicationFormSchema.parse(form), old);
    expect(saved.deploymentManagerServerId).toBe("manager");
    expect(saved).not.toHaveProperty("gatewayServerId");
    expect(saved.swarmRuntime).not.toHaveProperty("publishedPort");
    expect(saved.swarmRuntime?.services).toMatchObject([
      { slotKey: "web", serviceName: "web-1", serverId: undefined },
      { slotKey: "admin", serviceName: "web-2", serverId: undefined },
    ]);
    for (const service of saved.swarmRuntime?.services ?? [])
      expect(service).not.toHaveProperty("publishedPort");
    expect(saved.swarmRuntime).not.toHaveProperty("stackName");
  });
});
