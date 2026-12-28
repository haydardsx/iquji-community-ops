import { IqujiButton } from "@iquji-community/web-component";
import { useState } from "react";
import type { OperationRun } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { swarmRebuildRecoveryOperationId } from "../swarm-rebuild-recovery";
import { ServerSwarmRebuildRecovery } from "./ServerSwarmRebuildRecovery";

export function ServerOperationHistory({
  serverId,
  pluginId,
}: {
  serverId: string;
  pluginId?: string;
}) {
  const { t } = useI18n();
  const [recovering, setRecovering] = useState<OperationRun | null>(null);
  return (
    <>
      <OperationHistoryButton
        scope={{
          serverId,
          section: "server-runtime",
          ...(pluginId ? { pluginId } : { navigation: "servers" as const }),
        }}
        renderActions={(run, rows, index) => {
          const originalId = swarmRebuildRecoveryOperationId(run);
          if (
            !originalId ||
            rows.findIndex(
              (candidate) => swarmRebuildRecoveryOperationId(candidate) === originalId,
            ) !== index
          )
            return null;
          return (
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="refresh" />}
              onClick={() => setRecovering(run)}
            >
              {t("servers.continueRecovery")}
            </IqujiButton>
          );
        }}
      />
      {recovering ? (
        <ServerSwarmRebuildRecovery run={recovering} onClose={() => setRecovering(null)} />
      ) : null}
    </>
  );
}
