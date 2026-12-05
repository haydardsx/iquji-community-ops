import { z } from "zod";

export const certificateHandoverPreviewSchema = z.object({
  serverId: z.string().min(1),
  pluginInstanceId: z.string().min(1),
  revision: z.string().min(1),
  certificateIds: z.array(z.string().min(1)).min(1),
  certificates: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().optional(),
        domains: z.array(z.string().min(1)).min(1),
        fingerprint: z.string().min(1),
      }),
    )
    .min(1),
  outageBudgetSeconds: z.literal(120),
  preservesFingerprints: z.literal(true),
  requiresConfirmation: z.literal(true),
});

export type CertificateHandoverPreview = z.infer<typeof certificateHandoverPreviewSchema>;
