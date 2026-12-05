import { z } from "zod";
import { pluginHostBindingSchema } from "./plugins";

export const certificateAccountInputSchema = z.object({
  name: z.string().min(1).max(120),
  config: z.record(z.unknown()),
  hostBindings: z.array(pluginHostBindingSchema),
});
export const certificateAccountSchema = certificateAccountInputSchema.extend({
  id: z.string(),
  inUse: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export const certificateAccountsSchema = z.object({ items: z.array(certificateAccountSchema) });
export type CertificateAccount = z.infer<typeof certificateAccountSchema>;
export type CertificateAccountInput = z.infer<typeof certificateAccountInputSchema>;

/** Let's Encrypt 允许无联系邮箱的账户；其他签发机构沿用必填规则。 */
export function certificateAccountEmailRequired(config: Record<string, unknown>) {
  const provider = String(config.provider ?? (config.directoryUrl ? "custom" : "letsencrypt"));
  return !["letsencrypt", "letsencrypt-staging"].includes(provider);
}
