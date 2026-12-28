import { z } from "zod";

export const pluginActionSchema = z.object({
  id: z.string(),
  title: z.string(),
  controlId: z.string(),
  permission: z.string(),
  readOnly: z.boolean().optional(),
  inputSchema: z.record(z.unknown()),
});
const homeCardSize = z.enum(["small", "medium", "large"]);
const allowedSizes = z
  .array(homeCardSize)
  .min(1)
  .max(3)
  .refine((sizes) => new Set(sizes).size === sizes.length)
  .optional();
function validHomeSize(card: {
  defaultSize: z.infer<typeof homeCardSize>;
  allowedSizes?: z.infer<typeof homeCardSize>[];
}) {
  return !card.allowedSizes || card.allowedSizes.includes(card.defaultSize);
}
export const pluginHomeCardSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    defaultSize: homeCardSize.default("small"),
    allowedSizes,
    action: z.string().min(1),
  })
  .refine(validHomeSize);
const pluginHomeVisualSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("sparkline"),
    points: z.array(z.number().finite()).min(2).max(24),
    label: z.string().max(80).optional(),
  }),
  z.object({
    kind: z.literal("bars"),
    points: z.array(z.number().finite().nonnegative()).min(1).max(24),
    max: z.number().finite().positive().optional(),
    label: z.string().max(80).optional(),
  }),
  z.object({
    kind: z.literal("progress"),
    value: z.number().finite().nonnegative(),
    max: z.number().finite().positive(),
    label: z.string().max(80).optional(),
  }),
]);
const percent = z.number().finite().min(0).max(100).optional();
export const homeResourceSchema = z
  .object({
    instanceId: z.string().min(1).max(120).optional(),
    serverId: z.string().min(1).max(160),
    serverName: z.string().min(1).max(160),
    agentStatus: z.string().min(1).max(48),
    sampleStatus: z.enum(["fresh", "stale", "unknown"]),
    cpuPercent: percent,
    memoryPercent: percent,
    diskPercent: percent,
    networkReceivedBytes: z.number().finite().nonnegative().optional(),
    networkSentBytes: z.number().finite().nonnegative().optional(),
  })
  .strict();
export type HomeResource = z.infer<typeof homeResourceSchema>;
const homeTarget = z
  .object({
    page: z.literal("plugins"),
    search: z
      .record(z.string().max(160))
      .refine((search) =>
        Object.keys(search).every((key) =>
          [
            "pluginId",
            "instanceId",
            "projectId",
            "deploymentId",
            "section",
            "serverId",
            "tab",
            "tunnelId",
          ].includes(key),
        ),
      ),
  })
  .strict();
export const pluginHomeCardSummarySchema = z
  .object({
    id: z.string().min(1),
    owner: z.literal("plugin"),
    pluginId: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    defaultSize: homeCardSize,
    allowedSizes,
    status: z.enum(["ready", "warning", "error", "unavailable"]),
    metric: z.object({ value: z.string(), label: z.string() }).optional(),
    summary: z.string().optional(),
    visual: pluginHomeVisualSchema.optional(),
    resources: z.array(homeResourceSchema).max(24).optional(),
    target: homeTarget.optional(),
    items: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          secondary: z.string().optional(),
          status: z.string().optional(),
          target: homeTarget.optional(),
        }),
      )
      .max(5),
  })
  .refine(validHomeSize)
  .refine(
    (card) =>
      card.id.startsWith(`plugin.${card.pluginId}.`) && card.id.length > card.pluginId.length + 8,
  )
  .refine((card) => new Set(card.items.map((item) => item.id)).size === card.items.length)
  .refine((card) =>
    [card.target, ...card.items.map((item) => item.target)].every(
      (target) => !target || target.search.pluginId === card.pluginId,
    ),
  );
export const pluginHomeCardsSchema = z.object({
  items: z.array(z.unknown()).transform((items) =>
    items.flatMap((item) => {
      const card = pluginHomeCardSummarySchema.safeParse(item);
      return card.success ? [card.data] : [];
    }),
  ),
  total: z.number(),
});
export const pluginHostBindingSchema = z.object({
  assetKind: z.enum(["project", "application", "server", "domain"]).optional(),
  assetId: z.string().optional(),
  objectId: z.string().optional(),
  name: z.string(),
  secretRef: z.string().optional(),
});
export const pluginManifestSchema = z.object({
  workspace: z
    .object({ title: z.string().min(1).max(120), description: z.string().max(300).optional() })
    .optional(),
  templateAction: z.string().optional(),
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
        kind: z.enum(["secret-read", "instance-query", "configuration", "asset-read"]),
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
    .nullish(),
  configSchema: z.record(z.unknown()),
  actions: z.array(pluginActionSchema),
  homeCards: z.array(pluginHomeCardSchema).optional(),
  frontend: z.string().optional(),
  reversible: z.boolean(),
});
const count = z.number().int().nonnegative();
export const pluginPackageSchema = z.object({
  removalImpact: z
    .object({
      instances: count,
      runningInstances: count,
      dependents: count,
      activeTasks: count,
      references: count,
      environments: count,
      canDisable: z.boolean(),
      canRemove: z.boolean(),
    })
    .optional(),
  choice: z.enum(["disabled", "removed"]).optional(),
  id: z.string(),
  manifest: pluginManifestSchema,
  builtin: z.boolean(),
  digest: z.string(),
});
export const pluginInstanceSchema = z.object({
  updatedAt: z.string().optional(),
  id: z.string(),
  serverId: z.string(),
  pluginId: z.string(),
  packageId: z.string(),
  version: z.string(),
  status: z.string(),
  requiresReauthorization: z.boolean().optional(),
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
