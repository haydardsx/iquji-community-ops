import type { PluginPackage } from "@/contracts/plugins";
import type { OpsMessageKey } from "@/shared/i18n";

const builtinNames: Record<string, OpsMessageKey> = {
  "iquops-tinyslb": "pluginWorkspace.tinyslb",
  "iquops-frps": "pluginWorkspace.frps",
  "iquops-cert": "pluginWorkspace.cert",
  "iquops-health": "pluginWorkspace.health",
  "iquops-deploy": "pluginWorkspace.deploy",
};
// 内置插件名称随界面语言变化，技术身份保持稳定。
export function pluginDisplayName(
  manifest: Pick<PluginPackage["manifest"], "id" | "name">,
  t: (key: OpsMessageKey) => string,
) {
  const key = builtinNames[manifest.id];
  return key ? t(key) : manifest.name;
}
