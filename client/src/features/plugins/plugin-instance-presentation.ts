import type { PluginInstance } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import type { OpsMessageKey } from "@/shared/i18n";

export function pluginInstancePresentation(
  instance: PluginInstance,
  metrics?: ServerRuntimeMetrics,
) {
  if (
    instance.status === "running" &&
    ((instance.pluginId === "iquops-tinyslb" && metrics?.traefik === false) ||
      instance.sharedDependencies?.some((dependency) =>
        ["missing", "version_conflict"].includes(dependency.status),
      ))
  ) {
    return {
      label: "sharedEnvironment.pendingConfiguration" as OpsMessageKey,
      tone: "warning" as const,
    };
  }
  return {
    label: `plugins.status.${instance.status}` as OpsMessageKey,
    tone:
      instance.status === "running"
        ? ("success" as const)
        : instance.status === "failed"
          ? ("danger" as const)
          : ("neutral" as const),
  };
}
