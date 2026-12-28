import { describe, expect, it } from "vitest";
import type { PluginInstance, PluginPackage } from "@/contracts/plugins";
import type { ApplicationTemplate } from "@/features/projects/api";
import {
  cleanTemplatePluginBindings,
  resolveTemplatePlugins,
  templatePluginInitialBinding,
  templatePluginReuseConflict,
} from "./template-plugin-dependencies";

const pkg = (id: string, dependencies: { id: string; version: string }[] = []): PluginPackage => ({
  id: `${id}@1.0.0`,
  builtin: false,
  digest: "example-digest",
  manifest: {
    id,
    name: id,
    version: "1.0.0",
    protocolVersion: 1,
    capabilities: [],
    permissions: ["resource-read"],
    dependencies,
    configSchema: {},
    actions: [],
    reversible: true,
  },
});
const deploy = pkg("iquops-deploy");
const template = (
  plugins: ApplicationTemplate["plugins"] = [],
  provider = "image",
): ApplicationTemplate => ({
  id: "example-template",
  name: "Example",
  description: "",
  config: { sourceConfig: { provider } },
  plugins,
});
const declaration = (pluginId: string, config: Record<string, unknown> = {}) => ({
  pluginId,
  version: "1.0.0",
  role: "gateway" as const,
  config,
  permissions: ["resource-read"],
});
const instance = (patch: Partial<PluginInstance> = {}): PluginInstance => ({
  id: "example-instance",
  serverId: "gateway",
  pluginId: "example-b",
  packageId: "example-b@1.0.0",
  version: "1.0.0",
  status: "running",
  config: { endpoint: "https://example.com" },
  permissions: ["resource-read"],
  hostBindings: [{ name: "account", secretRef: "secret:example" }],
  ...patch,
});
const roles = { runtime: "runtime", gateway: "gateway" };

describe("模板插件依赖解析", () => {
  it("复用签发实例按模板指定的账户核验，不比较服务器保存的账户快照字段", () => {
    const cert = pkg("iquops-cert");
    cert.builtin = true;
    cert.manifest.capabilities = ["certificate-http01"];
    const [dependency] = resolveTemplatePlugins(
      template([declaration("iquops-cert", { certificateAccountId: "account" })]),
      roles,
      [cert],
    ).items;
    const installed = instance({
      pluginId: "iquops-cert",
      packageId: cert.id,
      config: { certificateAccountId: "account", provider: "custom" },
    });
    expect(templatePluginReuseConflict(dependency, installed)).toBeNull();
    expect(
      templatePluginReuseConflict(dependency, {
        ...installed,
        config: { certificateAccountId: "second" },
      }),
    ).toBe("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT");
  });
  it.each(["disabled", "removed"] as const)("不复用目录中状态为 %s 的制品", (choice) => {
    const result = resolveTemplatePlugins(template([declaration("example-a")]), roles, [
      { ...pkg("example-a"), choice },
      pkg("example-a-next"),
    ]);
    expect(result.items).toEqual([]);
    expect(result.issues).toEqual([
      { code: "PLUGIN_PACKAGE_NOT_FOUND", pluginId: "example-a", serverId: "gateway" },
    ]);
  });

  it("无声明时不创建依赖或权限，显式声明也不追加基础授权", () => {
    const builtin = { ...deploy, builtin: true };
    const empty = resolveTemplatePlugins(template(), roles, [builtin]);
    expect(empty.items).toEqual([]);
    expect(cleanTemplatePluginBindings([], empty.items, [])).toEqual([]);
    for (const pkg of [builtin, deploy]) {
      const direct = resolveTemplatePlugins(
        template([{ ...declaration(pkg.manifest.id), role: "runtime", permissions: [] }]),
        roles,
        [pkg],
      );
      expect(templatePluginInitialBinding(direct.items[0], []).permissions).toEqual([]);
      expect(cleanTemplatePluginBindings([], direct.items, [])).toEqual([]);
    }
  });
  it("递归使用后置显式声明，保留配置权限且未编辑时不生成覆盖", () => {
    const input = template([
      declaration("example-a"),
      declaration("example-b", { endpoint: "https://example.com" }),
    ]);
    const result = resolveTemplatePlugins(input, roles, [
      pkg("example-a", [{ id: "example-b", version: "1.0.0" }]),
      pkg("example-b"),
      deploy,
    ]);
    expect(result.issues).toEqual([]);
    expect(result.items.map((item) => item.pluginId)).toEqual(["example-b", "example-a"]);
    const bindings: Record<string, unknown>[] = [];
    const initial = templatePluginInitialBinding(result.items[0], bindings);
    expect(initial.config).toEqual({ endpoint: "https://example.com" });
    expect(initial.permissions).toEqual(["resource-read"]);
    expect(bindings).toEqual([]);
    expect(input.plugins?.[1].config).toEqual({ endpoint: "https://example.com" });
  });

  it("展示多级间接依赖，按插件及服务器去重", () => {
    const input = template([
      declaration("example-a"),
      { ...declaration("example-b"), role: "runtime" },
    ]);
    const result = resolveTemplatePlugins(input, roles, [
      pkg("example-a", [{ id: "example-b", version: "1.0.0" }]),
      pkg("example-b", [{ id: "example-c", version: "1.0.0" }]),
      pkg("example-c"),
      deploy,
    ]);
    expect(result.issues).toEqual([]);
    expect(
      result.items
        .filter((item) => item.serverId === "gateway")
        .map((item) => [item.pluginId, item.origin]),
    ).toEqual([
      ["example-c", "indirect"],
      ["example-b", "indirect"],
      ["example-a", "direct"],
    ]);
    expect(result.items.filter((item) => item.pluginId === "example-b")).toHaveLength(2);
  });

  it("明确拒绝版本、配置和循环冲突", () => {
    const catalog = [
      pkg("example-a", [{ id: "example-b", version: "1.0.0" }]),
      pkg("example-b", [{ id: "example-a", version: "1.0.0" }]),
      deploy,
    ];
    expect(
      resolveTemplatePlugins(template([declaration("example-a")]), roles, catalog).issues.map(
        (item) => item.code,
      ),
    ).toContain("PLUGIN_DEPENDENCY_CYCLE");
    expect(
      resolveTemplatePlugins(
        template([declaration("example-b"), { ...declaration("example-b"), version: "2.0.0" }]),
        roles,
        catalog,
      ).issues.map((item) => item.code),
    ).toContain("PLUGIN_DEPENDENCY_VERSION_MISMATCH");
    expect(
      resolveTemplatePlugins(
        template([declaration("example-b", { port: 80 }), declaration("example-b", { port: 81 })]),
        roles,
        catalog,
      ).issues.map((item) => item.code),
    ).toContain("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT");
  });

  it("构建与运行同机时合并显式构建配置，拒绝权限不一致或覆盖运行配置", () => {
    const runtime = { ...declaration("example-builder"), role: "runtime" as const };
    const build = { ...declaration("example-builder", { role: "build" }), role: "build" as const };
    const resolve = (items: ApplicationTemplate["plugins"]) =>
      resolveTemplatePlugins(template(items, "git"), { runtime: "one", build: "one" }, [
        pkg("example-builder"),
      ]);
    for (const items of [
      [runtime, build],
      [build, runtime],
    ]) {
      const result = resolve(items);
      expect(result.issues).toEqual([]);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ config: { role: "build" }, requiresBuild: true });
    }
    for (const conflict of [
      { ...runtime, config: { role: "runtime" } },
      { ...runtime, permissions: [] },
    ]) {
      expect(resolve([conflict, build]).issues[0]?.code).toBe(
        "APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT",
      );
    }
  });

  it("Git 只解析明确声明的构建提供者", () => {
    const result = resolveTemplatePlugins(
      template([{ ...declaration("example-builder", { role: "build" }), role: "build" }], "git"),
      { runtime: "one", build: "two" },
      [deploy, pkg("example-builder")],
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      pluginId: "example-builder",
      serverId: "two",
      requiresBuild: true,
    });
  });
  it("复用真实配置与权限，未获准的模板权限不能自动扩大", () => {
    const result = resolveTemplatePlugins(template([declaration("example-b")]), roles, [
      pkg("example-b"),
      deploy,
    ]);
    const dependency = result.items[0];
    expect(templatePluginReuseConflict(dependency, instance())).toBeNull();
    for (const item of [
      instance({ status: "stopped" }),
      instance({ requiresReauthorization: true }),
    ])
      expect(templatePluginReuseConflict(dependency, item)).toBe(
        "APPLICATION_TEMPLATE_INSTANCE_NOT_READY",
      );
    expect(templatePluginReuseConflict(dependency, instance({ permissions: [] }))).toBe(
      "APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT",
    );
    expect(
      templatePluginReuseConflict(dependency, instance({ packageId: "example-b@2.0.0" })),
    ).toBe("APPLICATION_TEMPLATE_INSTANCE_NOT_READY");
    const bindings = [{ pluginId: "example-b", serverId: "gateway", config: {}, permissions: [] }];
    expect(cleanTemplatePluginBindings(bindings, result.items, [instance()])).toEqual([]);
  });

  it("切换服务器后只保留新依赖图的绑定", () => {
    const result = resolveTemplatePlugins(
      template([declaration("example-b")]),
      { ...roles, gateway: "new-gateway" },
      [pkg("example-b"), deploy],
    );
    const old = { pluginId: "example-b", serverId: "gateway", config: { value: "old" } };
    const next = { pluginId: "example-b", serverId: "new-gateway", config: { value: "new" } };
    expect(cleanTemplatePluginBindings([old, next], result.items, [])).toEqual([next]);
    expect(
      resolveTemplatePlugins(template([], "git"), { runtime: "one" }, [deploy]).missingRoles,
    ).toEqual(["build"]);
  });
});
