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
    permissions: ["status-read"],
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
  permissions: ["status-read"],
});
const instance = (patch: Partial<PluginInstance> = {}): PluginInstance => ({
  id: "example-instance",
  serverId: "gateway",
  pluginId: "example-b",
  packageId: "example-b@1.0.0",
  version: "1.0.0",
  status: "running",
  config: { endpoint: "https://example.com" },
  permissions: ["status-read"],
  hostBindings: [{ name: "account", secretRef: "secret:example" }],
  ...patch,
});
const roles = { runtime: "runtime", gateway: "gateway" };

describe("模板插件依赖解析", () => {
  it("新建内置实例的基础授权进入真实预检绑定，保留用户配置和可选权限", () => {
    const builtin = { ...deploy, builtin: true };
    const result = resolveTemplatePlugins(template(), roles, [builtin]);
    const original = [
      {
        pluginId: "iquops-deploy",
        serverId: "runtime",
        config: { role: "build" },
        permissions: [],
        hostBindings: [{ name: "resource", secretRef: "secret:example" }],
      },
    ];
    const normalized = cleanTemplatePluginBindings(original, result.items, []);
    expect(normalized).toEqual([{ ...original[0], permissions: ["status-read"] }]);
    expect(original[0].permissions).toEqual([]);
    expect(templatePluginInitialBinding(result.items[0], [])).toMatchObject({
      permissions: ["status-read"],
      config: {},
    });
    expect(cleanTemplatePluginBindings([], result.items, [])).toEqual([
      templatePluginInitialBinding(result.items[0], []),
    ]);
    expect(cleanTemplatePluginBindings(normalized, result.items, [])).toEqual(normalized);
  });

  it("模板复用内置实例不补授权，外部插件和证书敏感权限不因声明新增而自动批准", () => {
    const builtin = { ...deploy, builtin: true };
    const existing = instance({
      pluginId: "iquops-deploy",
      packageId: builtin.id,
      serverId: "runtime",
      permissions: [],
    });
    const reused = resolveTemplatePlugins(template(), roles, [builtin]);
    expect(templatePluginReuseConflict(reused.items[0], existing)).toBeNull();
    expect(cleanTemplatePluginBindings([], reused.items, [existing])).toEqual([]);
    const certificate = { ...pkg("iquops-cert"), builtin: true };
    certificate.manifest.permissions = ["status-read", "certificate-eab", "certificate-request"];
    const source = template([
      { ...declaration("iquops-cert"), permissions: [] },
      { ...declaration("example-a"), permissions: [] },
    ]);
    const result = resolveTemplatePlugins(source, roles, [certificate, pkg("example-a"), deploy]);
    expect(templatePluginInitialBinding(result.items[0], []).permissions).toEqual(["status-read"]);
    expect(templatePluginInitialBinding(result.items[1], []).permissions).toEqual([]);
    expect(cleanTemplatePluginBindings([], result.items, [])).toHaveLength(1);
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
    expect(result.items.map((item) => item.pluginId)).toEqual([
      "example-b",
      "example-a",
      "iquops-deploy",
    ]);
    const bindings: Record<string, unknown>[] = [];
    const initial = templatePluginInitialBinding(result.items[0], bindings);
    expect(initial.config).toEqual({ endpoint: "https://example.com" });
    expect(initial.permissions).toEqual(["status-read"]);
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

  it("Git 同机合并为构建角色，异机分别安装，显式运行角色不能降级构建需求", () => {
    const same = resolveTemplatePlugins(template([], "git"), { runtime: "one", build: "one" }, [
      deploy,
    ]);
    expect(same.items).toHaveLength(1);
    expect(same.items[0]).toMatchObject({ config: { role: "build" }, requiresBuild: true });
    const split = resolveTemplatePlugins(template([], "git"), { runtime: "one", build: "two" }, [
      deploy,
    ]);
    expect(split.items.map((item) => [item.serverId, item.config])).toEqual([
      ["one", {}],
      ["two", { role: "build" }],
    ]);
    const conflicting = template(
      [{ ...declaration("iquops-deploy", { role: "runtime" }), role: "runtime" }],
      "git",
    );
    expect(
      resolveTemplatePlugins(conflicting, { runtime: "one", build: "one" }, [deploy]).issues[0]
        .code,
    ).toBe("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED");
  });

  it("复用真实配置与权限，未获准的模板权限不能自动扩大", () => {
    const result = resolveTemplatePlugins(template([declaration("example-b")]), roles, [
      pkg("example-b"),
      deploy,
    ]);
    const dependency = result.items[0];
    expect(templatePluginReuseConflict(dependency, instance())).toBeNull();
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
