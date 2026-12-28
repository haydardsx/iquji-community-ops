import type { PluginInstance, PluginPackage } from "@/contracts/plugins";
import type { ApplicationTemplate } from "@/features/projects/api";

export type TemplatePluginBinding = Record<string, unknown>;
export type TemplatePluginDependency = {
  key: string;
  pluginId: string;
  version: string;
  serverId: string;
  config: Record<string, unknown>;
  permissions: string[];
  origin: "direct" | "indirect";
  requiresBuild: boolean;
  pkg: PluginPackage;
};
type Declaration = Omit<TemplatePluginDependency, "pkg">;
export type TemplatePluginIssue = { code: string; pluginId: string; serverId: string };

// 配置对象按键比较，数组顺序与后端修订摘要保持一致。
export function pluginConfigFingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(pluginConfigFingerprint).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${pluginConfigFingerprint(item)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function resolveTemplatePlugins(
  template: ApplicationTemplate,
  roles: Record<string, string>,
  packages: PluginPackage[],
) {
  const declarations = new Map<string, Declaration>();
  const runtimeKeys = new Set<string>();
  const items: TemplatePluginDependency[] = [];
  const issues: TemplatePluginIssue[] = [];
  const missingRoles = new Set<string>();
  const git =
    (template.config.sourceConfig as Record<string, unknown> | undefined)?.provider === "git";
  const issue = (code: string, item: Pick<Declaration, "pluginId" | "serverId">) => {
    if (
      !issues.some(
        (old) =>
          old.code === code && old.pluginId === item.pluginId && old.serverId === item.serverId,
      )
    )
      issues.push({ code, pluginId: item.pluginId, serverId: item.serverId });
  };
  // 显式配置必须先汇总，避免先遍历的间接依赖用空配置覆盖模板声明。
  for (const source of template.plugins ?? []) {
    const serverId = roles[source.role];
    if (!serverId) {
      missingRoles.add(source.role);
      continue;
    }
    const config = { ...source.config };
    const requiresBuild = source.role === "build" && config.role === "build";
    const next: Declaration = {
      key: `${source.pluginId}:${serverId}`,
      pluginId: source.pluginId,
      version: source.version,
      serverId,
      config,
      permissions: source.permissions ?? [],
      origin: "direct",
      requiresBuild,
    };
    const old = declarations.get(next.key);
    if (old) {
      // 空运行配置允许复用同机已声明的构建配置。显式配置和权限仍须一致。
      if (runtimeKeys.has(next.key) && !Object.keys(old.config).length && next.requiresBuild)
        old.config = next.config;
      else if (source.role === "runtime" && !Object.keys(next.config).length && old.requiresBuild)
        next.config = old.config;
      if (old.version !== next.version) issue("PLUGIN_DEPENDENCY_VERSION_MISMATCH", next);
      else if (
        pluginConfigFingerprint(old.config) !== pluginConfigFingerprint(next.config) ||
        pluginConfigFingerprint(old.permissions) !== pluginConfigFingerprint(next.permissions)
      )
        issue("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT", next);
      old.requiresBuild ||= next.requiresBuild;
    } else declarations.set(next.key, next);
    if (source.role === "runtime") runtimeKeys.add(next.key);
  }
  if (git && !roles.build) missingRoles.add("build");
  const visiting = new Set<string>();
  const seen = new Map<string, string>();
  const add = (pluginId: string, version: string, serverId: string) => {
    const key = `${pluginId}:${serverId}`;
    const declared = declarations.get(key);
    const item: Declaration = declared ?? {
      key,
      pluginId,
      version,
      serverId,
      config: {},
      permissions: [],
      origin: "indirect",
      requiresBuild: false,
    };
    if (item.version !== version || (seen.has(key) && seen.get(key) !== version)) {
      issue("PLUGIN_DEPENDENCY_VERSION_MISMATCH", item);
      return;
    }
    if (visiting.has(key)) {
      issue("PLUGIN_DEPENDENCY_CYCLE", item);
      return;
    }
    if (seen.has(key)) return;
    const pkg = packages.find((entry) => !entry.choice && entry.id === `${pluginId}@${version}`);
    if (!pkg) {
      issue("PLUGIN_PACKAGE_NOT_FOUND", item);
      return;
    }
    visiting.add(key);
    for (const dependency of pkg.manifest.dependencies)
      add(dependency.id, dependency.version, serverId);
    visiting.delete(key);
    seen.set(key, version);
    items.push({ ...item, pkg });
  };
  for (const item of declarations.values()) add(item.pluginId, item.version, item.serverId);
  return { items, issues, missingRoles: [...missingRoles] };
}

export function templatePluginReuseConflict(
  dependency: TemplatePluginDependency,
  instance: PluginInstance,
): string | null {
  if (
    instance.status !== "running" ||
    instance.requiresReauthorization ||
    instance.packageId !== dependency.pkg.id
  )
    return "APPLICATION_TEMPLATE_INSTANCE_NOT_READY";
  const signing =
    dependency.pkg.builtin && dependency.pkg.manifest.capabilities.includes("certificate-http01");
  const configConflict = signing
    ? !instance.config.certificateAccountId ||
      (Object.keys(dependency.config).length > 0 &&
        dependency.config.certificateAccountId !== instance.config.certificateAccountId)
    : Object.keys(dependency.config).length > 0 &&
      pluginConfigFingerprint(dependency.config) !== pluginConfigFingerprint(instance.config);
  if (
    configConflict ||
    dependency.permissions.some((permission) => !instance.permissions.includes(permission))
  )
    return "APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT";
  return null;
}

export function templatePluginInitialBinding(
  dependency: TemplatePluginDependency,
  bindings: TemplatePluginBinding[],
): TemplatePluginBinding {
  const binding = bindings.find(
    (item) => item.pluginId === dependency.pluginId && item.serverId === dependency.serverId,
  ) ?? {
    pluginId: dependency.pluginId,
    serverId: dependency.serverId,
    config: dependency.config,
    permissions: dependency.permissions,
    hostBindings: [],
  };
  return binding;
}

export function cleanTemplatePluginBindings(
  bindings: TemplatePluginBinding[],
  dependencies: TemplatePluginDependency[],
  instances: PluginInstance[],
): TemplatePluginBinding[] {
  const active = bindings.filter(
    (binding) =>
      dependencies.some(
        (dependency) =>
          dependency.pluginId === binding.pluginId && dependency.serverId === binding.serverId,
      ) &&
      !instances.some(
        (instance) =>
          instance.pluginId === binding.pluginId && instance.serverId === binding.serverId,
      ),
  );
  return active;
}
