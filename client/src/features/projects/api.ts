import { z } from "zod";
import type {
  Application,
  ApplicationDeploymentConfig,
  ApplicationRuntime,
  ApplicationServiceLogs,
  DeploymentEligibility,
  OperationRun,
  Page,
  Project,
} from "@/contracts/types";
import { fetchJson } from "@/shared/api/client";
import { deploymentSchema, operationSchema } from "./schemas";

const availability = z.enum(["available", "not_deployed", "unavailable"]);
const runtimeSchema = z.object({
  runtimeKind: z.enum(["docker", "swarm"]).optional(),
  availability,
  unavailableReason: z.string().optional(),
  status: z.enum(["running", "stopped", "degraded", "not_deployed", "unknown"]),
  checkedAt: z.string(),
  services: z.array(
    z.object({
      serviceSlotKey: z.string(),
      serviceId: z.string(),
      serviceName: z.string(),
      serverId: z.string(),
      expectedReplicas: z.number(),
      desiredReplicas: z.number(),
      runningReplicas: z.number(),
      healthStatus: z.string().optional(),
      startedAt: z.string().optional(),
      ports: z
        .array(
          z.object({
            name: z.string(),
            protocol: z.enum(["http", "tcp", "udp"]),
            containerPort: z.number().int().min(1).max(65535),
            publishedPort: z.number().int().min(1).max(65535).optional(),
            publishedHost: z.string().optional(),
            internalVerified: z.boolean().optional(),
            publishedVerified: z.boolean().optional(),
          }),
        )
        .optional(),
      tasks: z.array(
        z.object({
          id: z.string(),
          nodeId: z.string(),
          serverId: z.string().optional(),
          status: z.string(),
          error: z.string().optional(),
        }),
      ),
    }),
  ),
});
const logsSchema = z.object({
  availability,
  unavailableReason: z.string().optional(),
  checkedAt: z.string(),
  truncated: z.boolean(),
  items: z.array(
    z.object({
      id: z.string(),
      message: z.string(),
      timestamp: z.string().optional(),
      source: z.enum(["docker", "swarm", "application"]),
      serviceSlotKey: z.string(),
    }),
  ),
});
export const fetchProjects = () => fetchJson<Page<Project>>("projects");
export const fetchProjectApplications = (projectId: string) =>
  fetchJson<Page<Application>>(`projects/${projectId}/applications`);
export const createProject = (input: { name: string; description: string }) =>
  fetchJson<Project>("projects", { method: "POST", body: input });
export const updateProject = (id: string, input: { name: string; description: string }) =>
  fetchJson<Project>(`projects/${id}`, { method: "PUT", body: input });
export const deleteProject = (id: string) =>
  fetchJson<{ ok: boolean }>(`projects/${id}`, { method: "DELETE" });
const templatesSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      config: z.record(z.string(), z.unknown()),
      plugins: z
        .array(
          z.object({
            pluginId: z.string(),
            version: z.string(),
            role: z.enum(["runtime", "gateway", "build"]),
            action: z.string().optional(),
            config: z.record(z.string(), z.unknown()).optional(),
            permissions: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    }),
  ),
});
export type TemplateCatalog = z.infer<typeof templatesSchema>;
export type ApplicationTemplate = TemplateCatalog["items"][number];
export const fetchApplicationTemplates = async () =>
  templatesSchema.parse(await fetchJson("projects/application-templates"));
export const createApplication = (
  projectId: string,
  input: { name: string; description?: string; templateId?: string },
) => fetchJson<Application>(`projects/${projectId}/applications`, { method: "POST", body: input });
export const updateApplication = (id: string, input: { name: string; description?: string }) =>
  fetchJson<Application>(`projects/applications/${id}`, { method: "PUT", body: input });
export const deleteApplication = (id: string) =>
  fetchJson<{ ok: boolean }>(`projects/applications/${id}`, { method: "DELETE" });
export const saveDeploymentConfig = async (
  id: string,
  input: ApplicationDeploymentConfig,
): Promise<ApplicationDeploymentConfig> =>
  deploymentSchema.parse(
    await fetchJson(`deployments/${id}/deployment-config`, {
      method: "PUT",
      body: input,
    }),
  );
export async function fetchApplicationRuntime(id: string): Promise<ApplicationRuntime> {
  return runtimeSchema.parse(await fetchJson(`deployments/${id}/runtime`));
}
export async function fetchServiceLogs(id: string, slot: string): Promise<ApplicationServiceLogs> {
  return logsSchema.parse(
    await fetchJson(
      `logs/runtime?targetKind=application&targetId=${encodeURIComponent(id)}&source=service&serviceSlotKey=${encodeURIComponent(slot)}`,
    ),
  );
}
export async function fetchApplicationCommandLogs(
  id: string,
  slot: string,
  taskId: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    targetKind: "application",
    targetId: id,
    source: "application",
    serviceSlotKey: slot,
    taskId,
  });
  return logsSchema.parse(await fetchJson(`logs/runtime?${params}`, { method: "POST", signal }));
}

export const runApplicationAction = async (
  id: string,
  action: "start" | "stop" | "restart" | "uninstall",
  requestKey?: string,
  serviceSlotKey?: string,
): Promise<OperationRun> =>
  operationSchema.parse(
    await fetchJson(`deployments/${id}/${action}`, {
      method: "POST",
      ...(requestKey ? { requestKey } : {}),
      body: serviceSlotKey ? { serviceSlotKey } : {},
    }),
  );
export type QualificationPhase = "build" | "service" | "swarm";
export function fetchDeploymentEligibility(
  deploymentId: string,
  phase: QualificationPhase,
  runtimeKind: "docker" | "swarm",
  managerId?: string,
) {
  const params = new URLSearchParams({ phase, runtimeKind });
  if (phase === "swarm" && managerId) params.set("deploymentManagerServerId", managerId);
  return fetchJson<DeploymentEligibility>(
    `deployments/${encodeURIComponent(deploymentId)}/deployment-eligibility?${params}`,
  );
}
