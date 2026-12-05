import { describe, expect, it } from "vitest";
import type { PluginFrontend } from "@/contracts/plugins";
import { isolatedPluginDocument, parsePluginMessage } from "./bridge";

const source = {} as Window;
const frontend: PluginFrontend = {
  html: "",
  manifest: {
    id: "example-echo",
    name: "回声",
    version: "1.0.0",
    protocolVersion: 1,
    capabilities: [],
    permissions: ["echo"],
    dependencies: [],
    configSchema: { type: "object" },
    actions: [
      {
        id: "echo",
        title: "回声",
        controlId: "plugin.example-echo.echo",
        permission: "echo",
        inputSchema: { type: "object" },
      },
    ],
    reversible: true,
  },
  instance: {
    id: "instance-1",
    serverId: "server-1",
    pluginId: "example-echo",
    packageId: "example-echo@1.0.0",
    version: "1.0.0",
    status: "running",
    config: {},
    permissions: ["echo"],
  },
};
const request = {
  type: "iquops.plugin.invoke",
  protocolVersion: 1,
  session: "session-1",
  instanceId: "instance-1",
  requestId: "request-1",
  action: "echo",
  arguments: { message: "hello" },
};
describe("插件消息桥", () => {
  it("仅允许对应不透明窗口和实例的已授权动作", () => {
    expect(
      parsePluginMessage({ source, origin: "null", data: request }, source, "session-1", frontend)
        ?.action,
    ).toBe("echo");
  });
  it.each([
    { source: {} as Window, origin: "null", data: request },
    { source, origin: "https://example.com", data: request },
    { source, origin: "null", data: { ...request, instanceId: "another-instance" } },
    { source, origin: "null", data: { ...request, session: "another-session" } },
    { source, origin: "null", data: { ...request, action: "undeclared" } },
    { source, origin: "null", data: { ...request, target: "another-server" } },
  ])("拒绝伪造来源、身份和未声明字段", (event) => {
    expect(parsePluginMessage(event, source, "session-1", frontend)).toBeNull();
  });
  it("撤销权限后不再接受动作", () => {
    expect(
      parsePluginMessage({ source, origin: "null", data: request }, source, "session-1", {
        ...frontend,
        instance: { ...frontend.instance, permissions: [] },
      }),
    ).toBeNull();
  });
  it("在不可信内容之前限制网络、表单、框架和对象", () => {
    const value = isolatedPluginDocument('<script src="https://example.com/x.js"></script>');
    expect(value.indexOf("Content-Security-Policy")).toBeLessThan(value.indexOf("<script"));
    expect(value).toContain("connect-src 'none'");
    expect(value).toContain("form-action 'none'");
    expect(value).toContain("frame-src 'none'");
  });
});
