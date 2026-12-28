import type { GatewayHealth } from "@/contracts/gateway";
import type { PluginInstance } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import type { RuntimeCheck } from "@/features/servers/api";
import type { OpsMessageKey } from "@/shared/i18n";
import type { IqujiIconName } from "@/shared/ui/ops-icon";
import { bundledWorkspace } from "./workspace-registry";

export type PluginPurposeId =
  | "runtime"
  | "build"
  | "gateway"
  | "forwarding"
  | "tunnel"
  | "certificate"
  | "monitoring"
  | "external";
export type PluginPurposeState =
  | "ready"
  | "idle"
  | "missing"
  | "pending"
  | "failed"
  | "stopped"
  | "unknown"
  | "working";
export type PluginPurpose = {
  id: PluginPurposeId;
  title: OpsMessageKey;
  icon: IqujiIconName;
  state: PluginPurposeState;
  action: "view" | "install" | "build" | "forwarding" | "none";
};

const purposes: Record<PluginPurposeId, { title: OpsMessageKey; icon: IqujiIconName }> = {
  runtime: { title: "pluginPurpose.runtime", icon: "container" },
  build: { title: "pluginPurpose.build", icon: "wrench" },
  gateway: { title: "pluginPurpose.gateway", icon: "server-cog" },
  forwarding: { title: "pluginPurpose.forwarding", icon: "network" },
  tunnel: { title: "pluginPurpose.tunnel", icon: "link" },
  certificate: { title: "pluginPurpose.certificate", icon: "shield" },
  monitoring: { title: "pluginPurpose.monitoring", icon: "activity" },
  external: { title: "pluginPurpose.external", icon: "boxes" },
};

export function purposeStatus(state: PluginPurposeState) {
  return {
    label: `pluginPurpose.state.${state}` as OpsMessageKey,
    tone:
      state === "ready" || state === "idle"
        ? ("success" as const)
        : state === "failed"
          ? ("danger" as const)
          : state === "pending"
            ? ("warning" as const)
            : state === "working"
              ? ("info" as const)
              : ("neutral" as const),
  };
}

function instanceState(instance?: PluginInstance): PluginPurposeState {
  if (!instance) return "missing";
  if (["installing", "upgrading", "starting", "stopping", "uninstalling"].includes(instance.status))
    return "working";
  if (instance.status === "failed") return "failed";
  if (instance.status === "stopped") return "stopped";
  if (instance.status !== "running") return "unknown";
  if (
    instance.sharedDependencies?.some((dependency) =>
      ["missing", "version_conflict", "unavailable"].includes(dependency.status),
    )
  )
    return "pending";
  if (instance.sharedDependencies?.some((dependency) => dependency.status === "unknown"))
    return "unknown";
  return "ready";
}

/** 服务器摘要中的 health 为松散合同，只提取可核对身份的探测记录。 */
export function pluginProbeChecks(value: unknown): RuntimeCheck[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(
    (item): item is RuntimeCheck =>
      item !== null &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      item.details !== null &&
      typeof item.details === "object" &&
      typeof item.details.instanceId === "string" &&
      typeof item.details.pluginId === "string",
  );
}

function probeState(check: RuntimeCheck): PluginPurposeState {
  if (check.details?.state === "pending_configuration") return "pending";
  if (check.details?.state === "stopped") return "stopped";
  const status = check.outcome ?? check.status;
  if (status === "success" || status === "passed") return "ready";
  if (status === "danger" || status === "failed") return "failed";
  return "unknown";
}

function previousHealthState(instance?: PluginInstance): PluginPurposeState {
  const status = instance?.health?.status;
  if (status === "unhealthy" || status === "failed" || status === "unavailable") return "failed";
  if (status !== undefined && status !== "healthy") return "unknown";
  return "ready";
}

/** 用途是同一受管资源的业务视图，不据此创建第二个实例或分拆生命周期。 */
export function pluginPurposes(
  pluginId: string,
  instance?: PluginInstance,
  metrics: ServerRuntimeMetrics = {},
  gateway?: GatewayHealth,
  checks?: RuntimeCheck[],
): PluginPurpose[] {
  const base = instanceState(instance);
  const row = (
    id: PluginPurposeId,
    state = base,
    action: PluginPurpose["action"] = instance ? "view" : "install",
  ): PluginPurpose => ({ id, ...purposes[id], state, action });
  const unreachable = metrics.ssh === false;
  const findCheck = (kind: "instance" | "driver", driver?: string) =>
    checks?.find(
      (check) =>
        check.details?.pluginId === pluginId &&
        check.details.instanceId === instance?.id &&
        check.details.kind === kind &&
        (kind === "instance" || check.details.driver === driver),
    );
  const instanceCheck = findCheck("instance");
  const observedState =
    base !== "ready"
      ? base
      : unreachable
        ? "unknown"
        : instanceCheck
          ? probeState(instanceCheck)
          : checks
            ? "unknown"
            : previousHealthState(instance);
  const driverState = (driver: string, fallback: PluginPurposeState): PluginPurposeState => {
    if (observedState !== "ready") return observedState;
    const check = findCheck("driver", driver);
    return check ? probeState(check) : checks ? "unknown" : fallback;
  };
  switch (bundledWorkspace(pluginId)?.kind) {
    case "deployments": {
      const hasBuild = instance?.config.role === "build";
      const runtimeProbe = driverState("container", observedState);
      const runtimeState =
        runtimeProbe === "ready" && metrics.docker === false ? "pending" : runtimeProbe;
      const buildProbe = driverState(
        "build",
        metrics.jenkins === true ? "ready" : metrics.jenkins === false ? "pending" : "unknown",
      );
      const buildState = !hasBuild
        ? "missing"
        : runtimeState !== "ready"
          ? runtimeState
          : buildProbe === "ready" && metrics.jenkins === false
            ? "pending"
            : buildProbe;
      return [row("runtime", runtimeState), row("build", buildState, hasBuild ? "view" : "build")];
    }
    case "access": {
      const ingressProbe = driverState("ingress", "ready");
      const forwardingState = !instance
        ? "missing"
        : observedState === "stopped"
          ? "unknown"
          : ingressProbe !== "ready"
            ? ingressProbe
            : metrics.traefik === false
              ? "pending"
              : gateway?.status.lastError
                ? "failed"
                : gateway
                  ? "ready"
                  : "unknown";

      return [
        row("gateway", observedState),
        row(
          "forwarding",
          forwardingState,
          !instance
            ? "none"
            : metrics.traefik === false && observedState === "ready"
              ? "forwarding"
              : "view",
        ),
      ];
    }
    case "tunnels": {
      const tunnelProbe = driverState("tunnel", observedState);
      const tunnelState =
        tunnelProbe !== "ready"
          ? tunnelProbe
          : metrics.frps === false
            ? metrics.frpsStatus === "unknown"
              ? "unknown"
              : "failed"
            : metrics.frpsIdle === true
              ? "idle"
              : "ready";
      return [row("tunnel", tunnelState)];
    }
    case "certificates":
      return [row("certificate", observedState)];
    case "monitoring": {
      // 旧协调器的运行状态不能证明监控 Agent 可用；保留已有 Agent 的真实状态。
      const managedAgent = instance?.health?.runtimeKind === "monitoring-agent";
      const monitoringState = unreachable
        ? "unknown"
        : managedAgent
          ? observedState
          : metrics.agent === true
            ? "ready"
            : metrics.agent === false
              ? "missing"
              : "unknown";
      return [row("monitoring", monitoringState)];
    }
    default:
      return [row("external", observedState)];
  }
}

export function aggregatePurposeState(rows: PluginPurpose[]): PluginPurposeState {
  for (const state of ["failed", "working", "pending", "unknown"] as const) {
    if (rows.some((row) => row.state === state && row.action !== "none")) return state;
  }
  if (rows.some((row) => row.state === "ready")) return "ready";
  if (rows.some((row) => row.state === "idle")) return "idle";
  if (rows.some((row) => row.state === "stopped")) return "stopped";
  return "missing";
}

/** 显式深链不可静默替换成同服务器的其他实例。 */
export function resolvePluginTarget(
  instances: PluginInstance[],
  pluginId: string,
  serverId?: string,
  instanceId?: string,
) {
  if (!instanceId) {
    const matches = instances.filter(
      (item) => item.pluginId === pluginId && item.serverId === serverId,
    );
    return {
      instance: matches.length === 1 ? matches[0] : undefined,
      mismatch: matches.length > 1,
    };
  }
  const instance = instances.find((item) => item.id === instanceId);
  const mismatch =
    !instance ||
    instance.pluginId !== pluginId ||
    Boolean(serverId && instance.serverId !== serverId);
  return { instance: mismatch ? undefined : instance, mismatch };
}
