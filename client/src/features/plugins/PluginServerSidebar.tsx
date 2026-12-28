import {
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { fetchServers } from "@/features/servers/api";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import { pluginInstancePresentation } from "./plugin-instance-presentation";
import "./plugin-server-sidebar.css";

/** 按服务器选择网关或 FRPS 实例，并在列表中区分实例安装状态。 */
export function PluginServerSidebar({
  pluginId,
  serverId,
  onSelect,
}: {
  pluginId: "iquops-tinyslb" | "iquops-frps";
  serverId?: string;
  onSelect: (serverId: string) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const items = (servers.data?.items ?? []).filter((server) =>
    `${server.name} ${server.publicHost}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const failure = servers.error ?? instances.error;
  return (
    <section className="ops-plugin-server-sidebar" aria-label={t("servers.title")}>
      <IqujiInput
        aria-label={t("pluginWorkspace.searchServers")}
        placeholder={t("pluginWorkspace.searchServers")}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      {failure ? (
        <RequestErrorNotice title={t("pluginWorkspace.loadFailed")} message={String(failure)} />
      ) : null}
      {servers.isPending || instances.isPending ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : null}
      {!servers.isPending && !failure && !items.length ? (
        <IqujiEmptyState
          title={t(search.trim() ? "common.noOptions" : "pluginRuntime.noServers")}
          body={search.trim() ? undefined : t("pluginRuntime.addServer")}
        />
      ) : null}
      {items.map((server) => {
        const instance = (instances.data?.items ?? []).find(
          (item) => item.pluginId === pluginId && item.serverId === server.id,
        );
        const state = instance
          ? t(
              pluginInstancePresentation(
                instance,
                server.health?.metrics as ServerRuntimeMetrics | undefined,
              ).label,
            )
          : t("pluginServer.notInstalled");
        return (
          <div className="ops-plugin-server-sidebar__row" key={server.id}>
            <IqujiButton
              variant="ghost"
              className="ops-plugin-server-sidebar__select"
              aria-pressed={server.id === serverId}
              data-active={server.id === serverId || undefined}
              data-ops-guide-server={server.id}
              onClick={() => onSelect(server.id)}
            >
              <IqujiIcon decorative name="server" size={16} />
              <span className="ops-plugin-server-sidebar__copy">
                <strong>{server.name}</strong>
                <small>{server.publicHost || "—"}</small>
              </span>
              <span className="ops-plugin-server-sidebar__state">{state}</span>
            </IqujiButton>
            <OperationActivityDot
              scope={{ serverId: server.id, pluginId }}
              infrastructure
              interactive
            />
          </div>
        );
      })}
    </section>
  );
}
