import type { PluginPackage } from "@/contracts/plugins";
import type { OpsMessageKey, useI18n } from "@/shared/i18n";
import type { PendingPluginOperation } from "./PluginInstanceConfirmDialog";

/** 映射插件权限标识到可读中文/英文标签，外部声明保留原标识。 */
export function permissionLabel(permission: string, t: ReturnType<typeof useI18n>["t"]) {
  const key = `pluginRuntime.permission.${permission}` as OpsMessageKey;
  const label = t(key);
  return label === key ? permission : label;
}

/** 所有来源逐项授权。安装重试沿用原授权，升级不得扩权。 */
export function pluginOperationPermissions(
  pending: PendingPluginOperation,
  selected: string[],
  _pkg?: PluginPackage,
): string[] {
  const previous = pending.instance?.permissions ?? [];
  if (pending.input.action === "install_plugin" && pending.instance) return [...previous];
  const permissions = pending.intent === "enable-build" ? [...previous, ...selected] : selected;
  return [...new Set(permissions)];
}
