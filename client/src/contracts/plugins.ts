import { z } from "zod";

export const pluginActionSchema = z.object({
  id: z.string(),
  title: z.string(),
  controlId: z.string(),
  permission: z.string(),
  readOnly: z.boolean().optional(),
  inputSchema: z.record(z.unknown()),
});
export const pluginHomeCardSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  defaultSize: z.enum(["small", "medium", "large"]).default("small"),
  action: z.string().min(1),
});
export const pluginHomeCardSummarySchema = z.object({
  id: z.string().min(1),
  owner: z.literal("plugin"),
  pluginId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  defaultSize: z.enum(["small", "medium", "large"]),
  status: z.enum(["ready", "warning", "error", "unavailable"]),
  metric: z.object({ value: z.string(), label: z.string() }).optional(),
  summary: z.string().optional(),
  target: z.object({ page: z.literal("plugins"), search: z.record(z.string()) }).optional(),
  items: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      secondary: z.string().optional(),
      status: z.string().optional(),
      target: z.object({ page: z.literal("plugins"), search: z.record(z.string()) }).optional(),
    }),
  ),
});
export const pluginHomeCardsSchema = z.object({
  items: z.array(pluginHomeCardSummarySchema),
  total: z.number(),
});
export const pluginHostBindingSchema = z.object({
  name: z.string(),
  secretRef: z.string().optional(),
});
export const pluginManifestSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  protocolVersion: z.literal(1),
  image: z.string().optional(),
  capabilities: z.array(z.string()),
  hostCapabilities: z
    .array(
      z.object({
        name: z.string(),
        kind: z.enum(["secret-read", "instance-query", "configuration"]),
        permission: z.string(),
        schema: z.record(z.unknown()).optional(),
      }),
    )
    .optional(),
  permissions: z.array(z.string()),
  dependencies: z.array(z.object({ id: z.string(), version: z.string() })),
  environmentRequirements: z
    .array(
      z.object({
        capability: z.enum(["container.runtime", "container.orchestration"]),
        minimumVersion: z.string().optional(),
        beforeVersion: z.string().optional(),
      }),
    )
    .optional(),
  configSchema: z.record(z.unknown()),
  actions: z.array(pluginActionSchema),
  homeCards: z.array(pluginHomeCardSchema).optional(),
  frontend: z.string().optional(),
  reversible: z.boolean(),
});
export const pluginPackageSchema = z.object({
  id: z.string(),
  manifest: pluginManifestSchema,
  builtin: z.boolean(),
  digest: z.string(),
});
export const pluginInstanceSchema = z.object({
  id: z.string(),
  serverId: z.string(),
  pluginId: z.string(),
  packageId: z.string(),
  version: z.string(),
  status: z.string(),
  canRetryInstall: z.boolean().optional(),
  config: z.preprocess((value) => (value === null ? {} : value), z.record(z.unknown()).default({})),
  hostBindings: z.array(pluginHostBindingSchema).nullable().optional(),
  permissions: z
    .array(z.string())
    .nullable()
    .transform((value) => value ?? []),
  health: z.record(z.unknown()).optional(),
  checkedAt: z.string().optional(),
  sharedDependencies: z
    .array(
      z.object({
        capability: z.enum(["container.runtime", "container.orchestration"]),
        provider: z.literal("host"),
        scope: z.enum(["server", "cluster"]),
        resourceId: z.string(),
        serverId: z.string(),
        instanceId: z.string(),
        clusterId: z.string().optional(),
        status: z.enum(["ready", "missing", "unavailable", "unknown", "version_conflict"]),
        minimumVersion: z.string().optional(),
        beforeVersion: z.string().optional(),
      }),
    )
    .optional(),
});
export const pluginPackagesSchema = z.object({
  items: z.array(pluginPackageSchema),
  total: z.number(),
});
export const pluginInstancesSchema = z.object({
  items: z.array(pluginInstanceSchema),
  total: z.number(),
});
export const pluginFrontendSchema = z.object({
  html: z.string(),
  manifest: pluginManifestSchema,
  instance: pluginInstanceSchema,
});
export const pluginOperationSchema = z.object({
  action: z.enum([
    "install_plugin",
    "configure_plugin",
    "start_plugin",
    "stop_plugin",
    "upgrade_plugin",
    "uninstall_plugin",
    "invoke_plugin_action",
  ]),
  instanceId: z.string().optional(),
  packageId: z.string().optional(),
  config: z.record(z.unknown()).optional(),
  hostBindings: z.array(pluginHostBindingSchema).optional(),
  permissions: z.array(z.string()).optional(),
  pluginAction: z.string().optional(),
  arguments: z.record(z.unknown()).optional(),
});
export type PluginPackage = z.infer<typeof pluginPackageSchema>;
export type PluginInstance = z.infer<typeof pluginInstanceSchema>;
export type PluginFrontend = z.infer<typeof pluginFrontendSchema>;
export type PluginOperation = z.infer<typeof pluginOperationSchema>;

export const pluginOperationRunSchema = z
  .object({
    id: z.string().min(1),
    action: z.string(),
    status: z.string(),
    targetKind: z.string(),
    targetId: z.string(),
    targetName: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    summary: z.string().optional(),
    errorCode: z.string().optional(),
  })
  .passthrough();
