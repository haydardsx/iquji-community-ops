import { z } from "zod";

const targetHealthSchema = z.object({
  healthy: z.boolean(),
  successes: z.number(),
  failures: z.number(),
  observedAt: z.string(),
});

export const gatewayHealthSchema = z.object({
  serverId: z.string(),
  checkedAt: z.string(),
  status: z.object({
    driver: z.string(),
    applications: z
      .record(z.object({ applicationId: z.string(), revision: z.string(), appliedAt: z.string() }))
      .nullable()
      .transform((value) => value ?? {}),
    targets: z
      .record(targetHealthSchema)
      .nullable()
      .transform((value) => value ?? {}),
    routes: z
      .record(
        z.object({
          id: z.string(),
          applicationId: z.string(),
          consumer: z
            .object({
              pluginId: z.string(),
              kind: z.string(),
              resourceId: z.string(),
              resourceName: z.string().optional(),
              serverId: z.string().optional(),
            })
            .optional(),
          revision: z.string(),
          domains: z
            .array(z.object({ id: z.string().optional(), name: z.string(), tls: z.boolean() }))
            .nullable()
            .transform((value) => value ?? []),
          rules: z
            .array(z.object({ path: z.string(), pathHandling: z.string() }))
            .nullable()
            .transform((value) => value ?? []),
          targets: z.array(
            z.object({
              id: z.string(),
              nodeId: z.string().optional(),
              serverId: z.string().optional(),
              slotKey: z.string(),
              generation: z.string(),
              address: z.string(),
              port: z.number(),
              weight: z.number(),
              state: z.string(),
              health: z.object({
                protocol: z.string().optional(),
                path: z.string(),
                statusCodes: z.array(z.number()).nullable(),
              }),
              observation: targetHealthSchema.optional(),
            }),
          ),
          httpsOnly: z.boolean(),
        }),
      )
      .default({}),
    lastError: z.string().optional(),
  }),
});
export type GatewayHealth = z.infer<typeof gatewayHealthSchema>;

export const gatewayUpstreamSchema = z.object({
  id: z.string(),
  name: z.string(),
  protocol: z.enum(["http", "https"]),
  address: z.string(),
  port: z.number().int().min(1).max(65535),
  weight: z.number().int().min(1).max(1000),
});

export const gatewayRouteSchema = z.object({
  id: z.string(),
  applicationId: z.string(),
  applicationName: z.string(),
  name: z.string(),
  domainIds: z.array(z.string()),
  upstreams: z.array(gatewayUpstreamSchema),
  rules: z.array(
    z.object({
      path: z.string(),
      pathHandling: z.enum(["preserve", "strip_prefix"]),
    }),
  ),
  status: z.enum(["draft", "pending", "active", "failed", "disabled"]),
  lastError: z.string().optional(),
  updatedAt: z.string().optional(),
});
export const gatewayRoutesSchema = z.object({ items: z.array(gatewayRouteSchema) });
export type GatewayRouteConfig = z.infer<typeof gatewayRouteSchema>;
export type GatewayRouteInput = Omit<
  GatewayRouteConfig,
  "id" | "status" | "lastError" | "updatedAt"
>;
