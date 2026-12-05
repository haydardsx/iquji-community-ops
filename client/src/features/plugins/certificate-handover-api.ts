import { certificateHandoverPreviewSchema } from "@/contracts/certificate-handover";
import { pluginOperationRunSchema } from "@/contracts/plugins";
import { fetchJson } from "@/shared/api/client";

export async function previewCertificateHandover(serverId: string, pluginInstanceId: string) {
  return certificateHandoverPreviewSchema
    .refine(
      (preview) => preview.serverId === serverId && preview.pluginInstanceId === pluginInstanceId,
    )
    .parse(
      await fetchJson(
        `servers/${encodeURIComponent(serverId)}/certificate-handover?pluginInstanceId=${encodeURIComponent(pluginInstanceId)}`,
      ),
    );
}

export async function requestCertificateHandover(
  serverId: string,
  input: { pluginInstanceId: string; revision: string },
  requestKey: string,
) {
  return pluginOperationRunSchema.parse(
    await fetchJson(`servers/${encodeURIComponent(serverId)}/certificate-handover`, {
      method: "POST",
      body: input,
      requestKey,
    }),
  );
}
