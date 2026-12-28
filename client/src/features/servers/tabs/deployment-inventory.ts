import { queryOptions } from "@tanstack/react-query";
import type { Deployment } from "@/contracts/deployments";
import type { ProjectWorkspace, Server } from "@/contracts/types";
import { fetchJson } from "@/shared/api/client";
import type { DeploymentCandidate } from "./DeploymentCandidateRow";

export type DeploymentInventory = {
  previewId?: string;
  localServices?: { serviceId: string; serviceName: string; image: string; status: string }[];
  status: string;
  checkedAt?: string;
  applications: DeploymentCandidate[];
  errorCode?: string;
};

export type DeploymentOwnership = {
  deploymentIds: ReadonlySet<string>;
  applicationProjects: ReadonlyMap<string, string | undefined>;
};

export function deploymentOwnership(
  deployments: Deployment[] | undefined,
  workspaces: ProjectWorkspace[] | undefined,
): DeploymentOwnership | undefined {
  if (!deployments || !workspaces) return undefined;
  return {
    deploymentIds: new Set(deployments.map((deployment) => deployment.id)),
    applicationProjects: new Map(
      workspaces.flatMap((workspace) =>
        workspace.applications.map((app) => [app.id, workspace.project?.id] as const),
      ),
    ),
  };
}

/** 盘点沿用旧协议，applicationId 是部署标识，parentApplicationId 才是应用资产。 */
export function unmanagedDeployments(
  candidates: DeploymentCandidate[],
  ownership: DeploymentOwnership | undefined,
) {
  if (!ownership) return [];
  return candidates.filter((candidate) => {
    if (!candidate.applicationId || ownership.deploymentIds.has(candidate.applicationId))
      return false;
    if (candidate.importState === "managed" || candidate.importState === "update") return false;
    const owner = candidate.parentApplicationId || candidate.applicationId;
    return !ownership.applicationProjects.has(owner);
  });
}

export function deploymentInventory(server: Server) {
  return queryOptions({
    queryKey: ["server-deployments", server.id, server.sshHostFingerprint],
    queryFn: () =>
      fetchJson<DeploymentInventory>(`servers/${encodeURIComponent(server.id)}/deployments`),
    enabled: Boolean(server.sshHostFingerprint),
    gcTime: 0,
  });
}
