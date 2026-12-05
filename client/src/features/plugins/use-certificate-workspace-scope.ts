import type { Certificate } from "@/contracts/types";
import { useAutomationScope } from "@/shared/desktop/automation-controls";

export function useCertificateWorkspaceScope({
  instanceId,
  selectedId,
  certificates,
  ready,
  available,
  onSelect,
}: {
  instanceId?: string;
  selectedId?: string;
  certificates: Certificate[];
  ready: boolean;
  available: boolean;
  onSelect: (id: string) => void;
}) {
  useAutomationScope(
    "certificate-workspace",
    instanceId ?? "",
    "certificates",
    undefined,
    {
      certificate: {
        value: selectedId ?? "",
        run: (id) => {
          if (
            !ready ||
            !available ||
            !certificates.some(
              (item) =>
                item.id === id && (!instanceId || item.signingPluginInstanceId === instanceId),
            )
          )
            throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
          onSelect(id);
        },
      },
    },
    { ready, instanceId: instanceId ?? "", certificateId: selectedId ?? "", available },
  );
}
