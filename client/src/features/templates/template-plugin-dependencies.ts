import type { PluginInstance, PluginPackage } from "@/contracts/plugins";
import { builtinBasePermissions } from "@/features/plugins/plugin-operation-permissions";
import type { ApplicationTemplate } from "@/features/projects/api";

export type TemplatePluginBinding = Record<string, unknown>;
export type TemplatePluginDependency = {
  key: string;
  pluginId: string;
  version: string;
  serverId: string;
  config: Record<string, unknown>;
  permissions: string[];
  origin: "direct" | "indirect" | "automatic";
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
    const requiresBuild =
      source.pluginId === "iquops-deploy" &&
      (source.role === "build" || (git && serverId === roles.build));
    if (requiresBuild) {
      if (config.role && config.role !== "build")
        issue("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED", { ...source, serverId });
      config.role = "build";
    }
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
      if (old.version !== next.version) issue("PLUGIN_DEPENDENCY_VERSION_MISMATCH", next);
      else if (
        pluginConfigFingerprint(old.config) !== pluginConfigFingerprint(next.config) ||
        pluginConfigFingerprint(old.permissions) !== pluginConfigFingerprint(next.permissions)
      )
        issue("APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT", next);
      old.requiresBuild ||= next.requiresBuild;
    } else declarations.set(next.key, next);
  }
  for (const role of git ? ["runtime", "build"] : ["runtime"]) {
    const serverId = roles[role];
    if (!serverId) {
      missingRoles.add(role);
      continue;
    }
    const key = `iquops-deploy:${serverId}`;
    const item: Declaration = declarations.get(key) ?? {
      key,
      pluginId: "iquops-deploy",
      version: "1.0.0",
      serverId,
      config: {},
      permissions: [],
      origin: "automatic",
      requiresBuild: false,
    };
    if (item.version !== "1.0.0") issue("PLUGIN_DEPENDENCY_VERSION_MISMATCH", item);
    if (role === "build") {
      if (item.config.role && item.config.role !== "build")
        issue("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED", item);
      item.config.role = "build";
      item.requiresBuild = true;
    }
    declarations.set(key, item);
  }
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
    const pkg = packages.find((entry) => entry.id === `${pluginId}@${version}`);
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
  if (instance.packageId !== dependency.pkg.id) return "APPLICATION_TEMPLATE_INSTANCE_NOT_READY";
  if (
    (Object.keys(dependency.config).length > 0 &&
      pluginConfigFingerprint(dependency.config) !== pluginConfigFingerprint(instance.config)) ||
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
  const base = builtinBasePermissions(dependency.pkg);
  if (!base.length) return binding;
  return {
    ...binding,
    permissions: [...new Set([...((binding.permissions as string[]) ?? []), ...base])],
  };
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
  // 仅为待安装的内置实例补齐已展示的基础能力，不改写复用实例或外部授权。
  for (const dependency of dependencies) {
    if (
      !builtinBasePermissions(dependency.pkg).length ||
      instances.some(
        (instance) =>
          instance.pluginId === dependency.pluginId && instance.serverId === dependency.serverId,
      )
    )
      continue;
    const index = active.findIndex(
      (binding) =>
        binding.pluginId === dependency.pluginId && binding.serverId === dependency.serverId,
    );
    const binding = templatePluginInitialBinding(dependency, active);
    if (index < 0) active.push(binding);
    else active[index] = binding;
  }
  return active;
}
