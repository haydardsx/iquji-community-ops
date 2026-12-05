import type { PluginOperation, PluginPackage } from "@/contracts/plugins";
import type { PendingPluginOperation } from "./PluginInstanceConfirmDialog";
import { pluginOperationPermissions } from "./plugin-operation-permissions";

/** 能力入口直接确定本次变更，通用配置不隐式增减已启用的构建能力。 */
export function pluginOperationPayload(
  pending: PendingPluginOperation,
  editable: boolean,
  config: string,
  bindings: string,
  permissions: string[],
  pkg?: PluginPackage,
): PluginOperation {
  if (!editable) return { ...pending.input };
  let parsedConfig = JSON.parse(config);
  if (
    pending.intent === "enable-build" ||
    (pending.instance?.pluginId === "iquops-deploy" && pending.instance.config.role === "build")
  ) {
    parsedConfig = { ...parsedConfig, role: "build" };
  }
  return {
    ...pending.input,
    config: parsedConfig,
    hostBindings: JSON.parse(bindings),
    permissions: pluginOperationPermissions(pending, permissions, pkg),
  };
}
