import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SharedEnvironmentResource } from "@/contracts/shared-environment";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchServers } from "./api";
import { SharedEnvironmentSetup } from "./SharedEnvironmentSetup";
import type { EnvironmentCapability } from "./shared-environment-presentation";

/** 在所选资源详情中提供既有维护动作，不再生成第二份组件列表。 */
export function SharedEnvironmentMaintenance({
  serverId,
  capability,
  resource,
  suspended,
  onBusyChange,
}: {
  serverId: string;
  capability: EnvironmentCapability;
  resource?: SharedEnvironmentResource;
  suspended?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const server = servers.data?.items.find((item) => item.id === serverId);
  if (servers.error && !server)
    return (
      <RequestErrorNotice
        title={t("sharedEnvironment.loadFailed")}
        message={errorMessage(servers.error, t)}
      />
    );
  if (!server) return null;
  return (
    <SharedEnvironmentSetup
      key={`${serverId}:${capability}`}
      capability={capability}
      resource={resource}
      server={server}
      metrics={(server.health?.metrics ?? {}) as ServerRuntimeMetrics}
      servers={servers.data?.items ?? []}
      suspended={suspended}
      onBusyChange={onBusyChange}
      onRefresh={() => {
        for (const key of [
          "shared-environment",
          "server-health",
          "servers",
          "plugins",
          "monitoring-swarm",
        ])
          void client.invalidateQueries({ queryKey: [key] });
      }}
    />
  );
}
