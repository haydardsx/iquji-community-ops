import type { PluginPackage } from "@/contracts/plugins";
import type { useI18n } from "@/shared/i18n";
import type { PendingPluginOperation } from "./PluginInstanceConfirmDialog";

const managedPlugins = new Set([
  "iquops-deploy",
  "iquops-tinyslb",
  "iquops-frps",
  "iquops-health",
  "iquops-cert",
]);

/** 映射插件权限标识到可读中文/英文标签，外部声明保留原标识。 */
export function permissionLabel(permission: string, t: ReturnType<typeof useI18n>["t"]) {
  const key = `pluginRuntime.permission.${permission}` as "pluginRuntime.permission.status-read";
  const label = t(key);
  return label === key ? permission : label;
}

/** 仅审计过的内置插件将状态读取作为基础能力，外部权限仍须逐项选择。 */
export function builtinBasePermissions(pkg?: PluginPackage): string[] {
  return pkg?.builtin && managedPlugins.has(pkg.manifest.id)
    ? pkg.manifest.permissions.filter((permission) => permission === "status-read")
    : [];
}

/** 基础能力随本次安装或配置确认；升级不扩权，安装重试沿用原授权。 */
export function pluginOperationPermissions(
  pending: PendingPluginOperation,
  selected: string[],
  pkg?: PluginPackage,
): string[] {
  const previous = pending.instance?.permissions ?? [];
  if (pending.input.action === "install_plugin" && pending.instance) return [...previous];
  const permissions = pending.intent === "enable-build" ? [...previous, ...selected] : selected;
  const base =
    pending.input.action === "install_plugin" || pending.input.action === "configure_plugin"
      ? builtinBasePermissions(pkg)
      : builtinBasePermissions(pkg).filter((permission) => previous.includes(permission));
  return [...new Set([...permissions, ...base])];
}
