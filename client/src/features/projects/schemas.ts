import { z } from "zod";
import { sourceSchema } from "./application-source";
export const operationSchema = z.object({
  id: z.string(),
  action: z.string(),
  status: z.string(),
  targetKind: z.string(),
  targetId: z.string(),
  targetName: z.string().optional(),
  summary: z.string().optional(),
  errorCode: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const outputSchema = z.object({
  id: z.string().min(1),
  key: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  visibility: z.enum(["project", "cross_project"]),
  valueSource: z.enum([
    "plain_text",
    "variable",
    "secret_ref",
    "service_host",
    "service_port",
    "build_output",
  ]),
  plainValue: z.string().optional(),
  secretRef: z.string().optional(),
  variableKey: z.string().optional(),
  variableStage: z.enum(["runtime", "build"]).optional(),
  serviceSlotKey: z.string().optional(),
  portName: z.string().optional(),
  endpointMode: z.enum(["internal", "published"]).optional(),
});
export const portSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  protocol: z.enum(["http", "tcp", "udp"]),
  targetPort: z.number().int().min(1).max(65535),
  publishedPort: z.number().int().min(0).max(65535).optional(),
});
export const volumeNamePattern = /^[a-z][a-z0-9-]{0,39}$/;
export function canonicalVolumeTarget(target: string) {
  return `/${target.split("/").filter(Boolean).join("/")}`;
}
export function nextVolumeDefaults(volumes: readonly { name: string; target: string }[]) {
  const names = new Set(volumes.map((volume) => volume.name));
  const targets = new Set(volumes.map((volume) => canonicalVolumeTarget(volume.target)));
  let index = 1;
  while (true) {
    const suffix = index === 1 ? "" : `-${index}`;
    const name = `data${suffix}`;
    const target = `/data${suffix}`;
    if (!names.has(name) && !targets.has(target)) return { name, target };
    index += 1;
  }
}
export function validVolumeTarget(target: string) {
  if (
    !target.startsWith("/") ||
    target.startsWith("//") ||
    target.endsWith("/") ||
    target.includes("//") ||
    /[\0\r\n,]/.test(target)
  )
    return false;
  const segments = target.slice(1).split("/");
  return Boolean(
    segments.length && segments.every((part) => part && part !== "." && part !== ".."),
  );
}
const variableSchema = z.object({
  id: z.string().optional(),
  key: z.string(),
  valueSource: z.enum(["plain_text", "secret_ref", "output_ref"]).optional(),
  stage: z.enum(["runtime", "build"]).optional(),
  outputId: z.string().optional(),
  outputApplicationId: z.string().optional(),
  plainValue: z.string().optional(),
  secretRef: z.string().optional(),
  maskedSummary: z.string().optional(),
  valueType: z.string().optional(),
  isRequired: z.boolean().optional(),
  description: z.string().optional(),
  scope: z.enum(["global", "service"]).optional(),
  serviceSlotKey: z.string().optional(),
});
const serviceSchema = z.object({
  slotKey: z.string(),
  serverId: z.string(),
  serviceName: z.string(),
});
export const deploymentSchema = z
  .object({
    id: z.string().optional(),
    applicationId: z.string().optional(),
    sourceKind: z.enum(["git", "image", "package"]).optional(),
    runtimeKind: z.enum(["docker", "swarm"]).optional(),
    sourceConfig: sourceSchema.optional(),
    buildServerId: z.string().optional(),
    deploymentManagerServerId: z.string().optional(),
    services: z.array(serviceSchema).optional(),
    environmentVariables: z.array(variableSchema).optional(),
    outputVariables: z.array(outputSchema).optional(),
    deliveryConfig: z.record(z.unknown()).optional(),
    releaseStrategy: z.enum(["maintenance", "continuous"]).optional(),
    readiness: z
      .object({ path: z.string(), statusCodes: z.array(z.number().int().min(200).max(399)) })
      .optional(),
    coexistenceConfirmed: z.boolean().optional(),
    swarmRuntime: z
      .object({
        overlayNetwork: z.string().optional(),
        replicas: z.record(z.number().int().positive()).optional(),
        updateConfig: z.record(z.unknown()).optional(),
        rollbackConfig: z.record(z.unknown()).optional(),
      })
      .optional(),
    containerConfig: z
      .object({
        shellEntrypoint: z.literal(true).optional(),
        ports: z.array(portSchema).optional(),
        volumes: z.array(z.object({ name: z.string(), target: z.string() })).optional(),
        command: z.array(z.string()).optional(),
        initializeCommand: z.array(z.string()).optional(),
        healthCommand: z.array(z.string()).optional(),
        logCommand: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .passthrough();
