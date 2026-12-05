import { expect, it } from "vitest";
import type { PluginInstance, PluginPackage } from "@/contracts/plugins";
import type { PendingPluginOperation } from "./PluginInstanceConfirmDialog";
import { pluginOperationPayload } from "./plugin-operation-payload";

const instance: PluginInstance = {
  id: "instance_one",
  serverId: "server_one",
  pluginId: "iquops-deploy",
  packageId: "package_one",
  version: "1.0.0",
  status: "running",
  config: { role: "runtime" },
  permissions: ["status-read"],
};
const pending: PendingPluginOperation = {
  serverId: instance.serverId,
  instance,
  input: { action: "configure_plugin", instanceId: instance.id, packageId: instance.packageId },
};
const pkg: PluginPackage = {
  id: instance.packageId,
  builtin: true,
  digest: "builtin",
  manifest: {
    id: instance.pluginId,
    name: "Deployment",
    version: "1.0.0",
    protocolVersion: 1,
    permissions: ["status-read"],
    capabilities: [],
    dependencies: [],
    actions: [],
    configSchema: {},
    reversible: true,
  },
};

it("内置基础状态权限随确认启用，后续配置不因隐藏开关丢失", () => {
  const install = { serverId: instance.serverId, input: { action: "install_plugin" as const } };
  expect(pluginOperationPayload(install, true, "{}", "[]", [], pkg).permissions).toEqual([
    "status-read",
  ]);
  expect(pluginOperationPayload(pending, true, "{}", "[]", [], pkg).permissions).toEqual([
    "status-read",
  ]);
  const upgrade = { ...pending, input: { ...pending.input, action: "upgrade_plugin" as const } };
  expect(pluginOperationPayload(upgrade, true, "{}", "[]", [], pkg).permissions).toEqual([
    "status-read",
  ]);
  expect(
    pluginOperationPayload(
      { ...upgrade, instance: { ...instance, permissions: [] } },
      true,
      "{}",
      "[]",
      [],
      pkg,
    ).permissions,
  ).toEqual([]);
});

it("外部权限与证书敏感权限不自动授予，安装重试保持原授权", () => {
  const install = { serverId: instance.serverId, input: { action: "install_plugin" as const } };
  expect(
    pluginOperationPayload(install, true, "{}", "[]", [], { ...pkg, builtin: false }).permissions,
  ).toEqual([]);
  const cert = {
    ...pkg,
    manifest: {
      ...pkg.manifest,
      id: "iquops-cert",
      permissions: ["status-read", "certificate-eab", "certificate-request", "certificate-release"],
    },
  };
  expect(pluginOperationPayload(install, true, "{}", "[]", [], cert).permissions).toEqual([
    "status-read",
  ]);
  const retry = { ...install, instance: { ...instance, permissions: [] } };
  expect(pluginOperationPayload(retry, true, "{}", "[]", ["status-read"], pkg).permissions).toEqual(
    [],
  );
});

it("启用构建只增加能力，保留原实例已有授权", () => {
  expect(
    pluginOperationPayload({ ...pending, intent: "enable-build" }, true, "{}", "[]", [], pkg)
      .permissions,
  ).toEqual(["status-read"]);
});

it("启用构建直接配置原实例，保留引用与明确选择的权限", () => {
  const bindings = [{ capability: "status", resourceId: "resource_one" }];
  expect(
    pluginOperationPayload(
      { ...pending, intent: "enable-build" },
      true,
      '{"role":"runtime"}',
      JSON.stringify(bindings),
      ["status-read"],
    ),
  ).toEqual({
    action: "configure_plugin",
    instanceId: "instance_one",
    packageId: "package_one",
    config: { role: "build" },
    hostBindings: bindings,
    permissions: ["status-read"],
  });
});

it("普通配置和升级保留已启用构建能力，不产生伪降级", () => {
  for (const action of ["configure_plugin", "upgrade_plugin"] as const) {
    const input = pluginOperationPayload(
      {
        ...pending,
        input: { ...pending.input, action },
        instance: { ...instance, config: { role: "build" } },
      },
      true,
      '{"role":"runtime"}',
      "[]",
      [],
    );
    expect(input.config?.role).toBe("build");
    expect(input.instanceId).toBe(instance.id);
    expect(input.permissions).toEqual([]);
  }
});

it("普通运行实例配置不启用构建，安装重试沿用原能力", () => {
  expect(pluginOperationPayload(pending, true, '{"role":"runtime"}', "[]", []).config).toEqual({
    role: "runtime",
  });
  const retry = {
    ...pending,
    input: { ...pending.input, action: "install_plugin" as const },
    instance: { ...instance, canRetryInstall: true },
  };
  expect(pluginOperationPayload(retry, true, '{"role":"runtime"}', "[]", []).config).toEqual({
    role: "runtime",
  });
  expect(
    pluginOperationPayload(
      { ...pending, input: { action: "stop_plugin", instanceId: instance.id } },
      false,
      "",
      "",
      [],
    ),
  ).toEqual({ action: "stop_plugin", instanceId: instance.id });
});
