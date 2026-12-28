import type { Deployment, DeploymentInput } from "@/contracts/deployments";
import type { Page, ProjectWorkspace } from "@/contracts/types";
import { fetchJson } from "@/shared/api/client";

export const deploymentQueryKey = ["deployments"];
export function fetchDeployments(filters: { applicationId?: string; projectId?: string } = {}) {
  const params = new URLSearchParams();
  if (filters.applicationId) params.set("applicationId", filters.applicationId);
  if (filters.projectId) params.set("projectId", filters.projectId);
  return fetchJson<Page<Deployment>>(`deployments?${params}`);
}
export const fetchDeploymentWorkspace = (id: string) =>
  fetchJson<ProjectWorkspace>(`deployments/${encodeURIComponent(id)}/workspace`);
export const createDeployment = (input: DeploymentInput) =>
  fetchJson<Deployment>("deployments", { method: "POST", body: input });
export const updateDeployment = (id: string, input: { name: string }) =>
  fetchJson<Deployment>(`deployments/${encodeURIComponent(id)}`, { method: "PUT", body: input });
export const deleteDeployment = (id: string) =>
  fetchJson<{ ok: boolean }>(`deployments/${encodeURIComponent(id)}`, { method: "DELETE" });

export const fetchWorkspace = (projectId: string) =>
  fetchJson<ProjectWorkspace>(
    `deployments/project-workspace?projectId=${encodeURIComponent(projectId)}`,
  );
