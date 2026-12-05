import type { OpsMessageKey } from "@/shared/i18n";
import type { RuntimeCheck } from "./api";

export function pluginCheckPresentation(check: RuntimeCheck, t: (key: OpsMessageKey) => string) {
  const details = check.details;
  if (!details?.pluginId) {
    return {
      label: check.code === "PLATFORM" ? t("servers.pluginProbePlatform") : "SSH",
      summary:
        check.code === "SSH" && check.outcome === "passed"
          ? t("servers.pluginProbeSSHReady")
          : (check.summary ?? t("servers.noDiagnostics")),
    };
  }
  const drivers: Record<string, OpsMessageKey> = {
    container: "servers.pluginProbeDriver.container",
    build: "servers.pluginProbeDriver.build",
    ingress: "servers.pluginProbeDriver.ingress",
    tunnel: "servers.pluginProbeDriver.tunnel",
  };
  const summaries: Record<string, OpsMessageKey> = {
    PLUGIN_HEALTHY: "servers.pluginProbeReady",
    PLUGIN_DRIVER_READY: "servers.pluginProbeReady",
    PLUGIN_MANAGED: "servers.pluginProbeManaged",
    PLUGIN_STOPPED: "servers.pluginProbeStopped",
    PLUGIN_HEALTH_UNVERIFIED: "servers.pluginProbeUnverified",
    PLUGIN_DRIVER_CONFIGURATION_REQUIRED: "sharedEnvironment.pendingConfiguration",
  };
  return {
    label: t(drivers[details.driver ?? ""] ?? "servers.pluginProbeInstance"),
    summary: t(summaries[check.summary ?? ""] ?? "servers.pluginProbeFailed"),
  };
}
