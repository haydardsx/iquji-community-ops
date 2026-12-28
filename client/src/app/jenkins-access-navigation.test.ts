import { describe, expect, it } from "vitest";
import { jenkinsAccessDestination } from "./jenkins-access-navigation";

const instances = [
  { id: "gateway", pluginId: "iquops-tinyslb", serverId: "build" },
  { id: "deploy", pluginId: "iquops-deploy", serverId: "build" },
  { id: "other", pluginId: "iquops-deploy", serverId: "other-server" },
];

describe("旧 Jenkins 入口目标迁移", () => {
  it("同机多个候选时只接受精确部署实例，拒绝按列表顺序选择", () => {
    const candidates = [
      ...instances,
      { id: "second", pluginId: "iquops-deploy", serverId: "build" },
    ];
    expect(() =>
      jenkinsAccessDestination({ tab: "jenkins", serverId: "build" }, candidates),
    ).toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(() =>
      jenkinsAccessDestination({ tab: "jenkins", instanceId: "gateway" }, candidates),
    ).toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(
      jenkinsAccessDestination({ tab: "jenkins", instanceId: "second" }, candidates),
    ).toMatchObject({ pluginId: "iquops-deploy", serverId: "build", instanceId: "second" });
  });
  it("不把外部插件的同名页签或其他业务分区改写为 Jenkins", () => {
    expect(
      jenkinsAccessDestination({ pluginId: "example-publisher", tab: "jenkins" }, instances),
    ).toBeUndefined();
    expect(
      jenkinsAccessDestination({ tab: "tunnels", section: "jenkins" }, instances),
    ).toBeUndefined();
    expect(() =>
      jenkinsAccessDestination({ tab: "jenkins", instanceId: "gateway" }, [
        ...instances,
        instances[0],
      ]),
    ).toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
  });
  it("保留服务器、部署和日志上下文，并映射同机部署实例", () => {
    expect(
      jenkinsAccessDestination(
        {
          pluginId: "iquops-tinyslb",
          section: "jenkins",
          instanceId: "gateway",
          projectId: "project",
          operationId: "operation",
        },
        instances,
      ),
    ).toEqual({
      pluginId: "iquops-deploy",
      tab: "instances",
      section: "jenkins-access",
      serverId: "build",
      instanceId: "deploy",
      projectId: "project",
      operationId: "operation",
    });
  });
  it("缺少同机部署实例仍保留服务器，不替用户选择其他实例", () => {
    expect(
      jenkinsAccessDestination(
        { pluginId: "iquops-tinyslb", tab: "jenkins", serverId: "missing" },
        instances,
      ),
    ).toMatchObject({ pluginId: "iquops-deploy", serverId: "missing", instanceId: undefined });
    expect(() =>
      jenkinsAccessDestination(
        { pluginId: "iquops-tinyslb", tab: "jenkins", instanceId: "deleted" },
        instances,
      ),
    ).toThrow("AUTOMATION_OBJECT_DELETED");
    expect(() =>
      jenkinsAccessDestination(
        {
          pluginId: "iquops-tinyslb",
          tab: "jenkins",
          instanceId: "gateway",
          serverId: "other-server",
        },
        instances,
      ),
    ).toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
  });
});
