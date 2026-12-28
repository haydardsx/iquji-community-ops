import type { PluginInstance, PluginOperation } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import type { OpsMessageKey } from "@/shared/i18n";

export function needsPluginAuthorization(instance: PluginInstance) {
  return instance.status === "unverified" || instance.requiresReauthorization === true;
}

export function isMonitoringEnable(pluginId?: string, action?: PluginOperation["action"]) {
  return pluginId === "iquops-health" && (action === "install_plugin" || action === "start_plugin");
}

export function pluginInstancePresentation(
  instance: PluginInstance,
  metrics?: ServerRuntimeMetrics,
) {
  if (
    instance.pluginId === "iquops-tinyslb" &&
    instance.status === "running" &&
    !needsPluginAuthorization(instance) &&
    instance.health?.status !== "healthy"
  )
    return { label: "plugins.status.unverified" as const, tone: "warning" as const };
  if (needsPluginAuthorization(instance))
    return { label: "pluginWorkspace.reauthorize" as const, tone: "warning" as const };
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
  if (instance.pluginId === "iquops-frps" && instance.status === "running") {
    const idle = metrics?.frpsStatus
      ? metrics.frpsStatus === "installed"
      : (metrics?.frpsIdle ?? instance.health?.idle);
    if (idle === true)
      return { label: "pluginPurpose.state.idle" as const, tone: "success" as const };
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
