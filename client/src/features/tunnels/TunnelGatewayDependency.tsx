import { IqujiButton, IqujiTag } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { fetchGatewayHealth, fetchPluginInstances, pluginQueryKey } from "@/features/plugins/api";
import { pluginProbeChecks, pluginPurposes } from "@/features/plugins/plugin-purpose";
import { useI18n } from "@/shared/i18n";

export function TunnelGatewayDependency({
  server,
  onConfigure,
}: {
  server?: Server;
  onConfigure: () => void;
}) {
  const { t } = useI18n();
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const gateway = instances.data?.items.find(
    (item) => item.pluginId === "iquops-tinyslb" && item.serverId === server?.id,
  );
  const metrics = server?.health?.metrics as ServerRuntimeMetrics | undefined;
  const health = useQuery({
    queryKey: [...pluginQueryKey, "gateway-health", server?.id],
    queryFn: () => fetchGatewayHealth(server?.id ?? ""),
    enabled: Boolean(server && gateway?.status === "running"),
    retry: false,
  });
  const ready = pluginPurposes(
    "iquops-tinyslb",
    gateway,
    metrics,
    health.data,
    pluginProbeChecks(server?.health?.checks),
  ).some((purpose) => purpose.id === "forwarding" && purpose.state === "ready");
  return (
    <div className="ops-tunnel-dependency">
      <div>
        <strong>{t("pluginWorkspace.tinyslb")}</strong>
        <span>{server?.name}</span>
      </div>
      <IqujiTag tone={ready ? "success" : "warning"}>
        {t(ready ? "tunnels.dependencyReady" : "tunnels.gatewayRequired")}
      </IqujiTag>
      <IqujiButton compact variant="secondary" onClick={onConfigure}>
        {t(ready ? "common.details" : "tunnels.configureGateway")}
      </IqujiButton>
    </div>
  );
}
