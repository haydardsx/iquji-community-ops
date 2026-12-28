import { describe, expect, it } from "vitest";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { applicationFormSchema, configPayload, formValues } from "./model";

const config: ApplicationDeploymentConfig = {
  deploymentManagerServerId: "manager",
  sourceConfig: { provider: "image", image: "example/service:1" },
  containerConfig: {
    ports: [{ name: "web", protocol: "http", targetPort: 3000, publishedPort: 8080 }],
  },
  services: [{ slotKey: "main", serviceName: "example", serverId: "worker" }],
};

describe("应用访问入口", () => {
  it("无端口服务的保存不会生成默认 HTTP 入口", () => {
    const input = { ...config, containerConfig: { ...config.containerConfig, ports: [] } };
    const saved = configPayload(applicationFormSchema.parse(formValues(input)), input);
    expect(saved.containerConfig?.ports).toEqual([]);
    expect(saved.containerConfig).not.toHaveProperty("containerPort");
    expect(saved.containerConfig).not.toHaveProperty("publishedPort");
  });
  it("首次保存服务不会自动创建端口", () => {
    const { containerConfig: _container, ...blank } = config;
    const saved = configPayload(applicationFormSchema.parse(formValues(blank)), blank);
    expect(saved.containerConfig?.ports).toEqual([]);
    expect(saved.containerConfig).not.toHaveProperty("containerPort");
  });
  it("普通配置保存不覆盖单独维护的公开端口", () => {
    const saved = configPayload(applicationFormSchema.parse(formValues(config)), config);
    expect(saved.deploymentManagerServerId).toBeFalsy();
    expect(saved.containerConfig?.ports).toEqual([
      { name: "web", protocol: "http", targetPort: 3000 },
    ]);
    expect(saved.services).toMatchObject([
      { slotKey: "main", serviceName: "example", serverId: "worker" },
    ]);
  });
});
