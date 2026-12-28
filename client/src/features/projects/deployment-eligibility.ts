import { useQuery } from "@tanstack/react-query";
import type { ApplicationDeploymentConfig, DeploymentEligibility } from "@/contracts/types";
import { serviceServerIds } from "@/features/deployments/services";
import { fetchDeploymentEligibility, type QualificationPhase } from "./api";

export type ServerCheck = DeploymentEligibility["servers"][number];

export function useServerChecks(
  deploymentId: string,
  phase: QualificationPhase,
  runtimeKind: "swarm" | "docker",
  managerId?: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["deployment-eligibility", deploymentId, phase, runtimeKind, managerId],
    queryFn: () => fetchDeploymentEligibility(deploymentId, phase, runtimeKind, managerId),
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: enabled ? 15000 : false,
  });
}

export function selectedReady(ids: string[], rows?: ServerCheck[]) {
  return (
    ids.length > 0 && ids.every((id) => rows?.some((row) => row.serverId === id && row.eligible))
  );
}

/** 以选中的部署管理节点为基准，避免管理节点未就绪时将其他服务器误报为同一集群。 */
export function swarmNodeState(
  check: ServerCheck | undefined,
  managerId: string,
  manager?: ServerCheck,
) {
  if (!check) return "missing";
  if (check.action && check.action !== "swarm") return "blocked";
  const reasons = new Set(check.reasons.map((item) => item.code));
  if (reasons.has("SWARM_NOT_INITIALIZED")) return "notJoined";
  if (reasons.has("SWARM_JOIN_PENDING")) return "joining";
  if (reasons.has("SWARM_CLUSTER_MISMATCH")) return "mismatch";
  if (reasons.has("SWARM_PROBE_FAILED")) return "probeFailed";
  if (reasons.has("SWARM_MANAGER_SSH_UNAVAILABLE")) return "managerOffline";
  if (check.serverId === managerId && check.role === "worker") return "wrongRole";
  if (!check.eligible || !check.clusterId || (check.role !== "manager" && check.role !== "worker"))
    return "unverified";
  if (!manager?.eligible || manager.role !== "manager" || !manager.clusterId)
    return "managerPending";
  return manager.clusterId === check.clusterId ? "ready" : "mismatch";
}

export function swarmReadiness(ids: string[], managerId: string, checks?: ServerCheck[]) {
  const manager = ids.includes(managerId)
    ? checks?.find((row) => row.serverId === managerId)
    : undefined;
  const nodes = ids.map((id) => {
    const check = checks?.find((row) => row.serverId === id);
    return { id, check, state: swarmNodeState(check, managerId, manager) };
  });
  const readyCount = nodes.filter((node) => node.state === "ready").length;
  return { nodes, readyCount, clusterReady: ids.length > 0 && readyCount === ids.length };
}

export function deploymentReadiness(
  config: ApplicationDeploymentConfig,
  service?: ServerCheck[],
  build?: ServerCheck[],
  swarm?: ServerCheck[],
) {
  const ids = serviceServerIds(config.services);
  const manager = config.deploymentManagerServerId;
  const git = config.sourceKind === "git";
  const sourceReady = Boolean(
    config.sourceConfig &&
      (config.sourceKind === "package"
        ? !["git", "image"].includes(config.sourceConfig.provider)
        : config.sourceConfig.provider === config.sourceKind) &&
      (!git || (config.buildServerId && selectedReady([config.buildServerId], build))),
  );
  const servicesReady =
    !config.services?.some((service) => !service.serverId) &&
    selectedReady(ids, service) &&
    (config.runtimeKind !== "docker" || ids.length === 1);
  const { readyCount, clusterReady } =
    config.runtimeKind === "swarm"
      ? swarmReadiness(ids, manager ?? "", swarm)
      : { readyCount: 0, clusterReady: true };
  return {
    sourceReady,
    servicesReady,
    clusterReady,
    readyCount,
    total: ids.length,
    ready: Boolean(config.runtimeKind && sourceReady && servicesReady && clusterReady),
  };
}

export function useDeploymentReadiness(deploymentId: string, config: ApplicationDeploymentConfig) {
  const kind = config.runtimeKind ?? "docker";
  const active = !!config.runtimeKind && !!config.sourceKind;
  const basic = useServerChecks(
    deploymentId,
    "service",
    kind,
    undefined,
    active && !!config.services?.some((service) => !!service.serverId),
  );
  const build = useServerChecks(
    deploymentId,
    "build",
    kind,
    undefined,
    active && config.sourceKind === "git" && !!config.buildServerId,
  );
  const swarm = useServerChecks(
    deploymentId,
    "swarm",
    kind,
    config.deploymentManagerServerId,
    active && kind === "swarm" && !!config.deploymentManagerServerId,
  );
  return {
    ...deploymentReadiness(
      config,
      basic.isError ? undefined : basic.data?.servers,
      build.isError ? undefined : build.data?.servers,
      swarm.isError ? undefined : swarm.data?.servers,
    ),
    checking: basic.isLoading || build.isLoading || swarm.isLoading,
  };
}
