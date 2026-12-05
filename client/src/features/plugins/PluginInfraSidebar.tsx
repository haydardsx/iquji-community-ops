import {
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import type { GatewayHealth } from "@/contracts/gateway";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import type { RuntimeCheck } from "@/features/servers/api";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import {
  aggregatePurposeState,
  pluginProbeChecks,
  pluginPurposes,
  purposeStatus,
} from "./plugin-purpose";

/** 服务器与实例抽屉左侧的服务器选择栏，统一各插件的服务器筛选与实例概览入口。 */
export function PluginInfraSidebar({
  pluginId,
  servers,
  instances,
  selectedServer,
  search,
  isLoading,
  disabled = false,
  currentGateway,
  currentMetrics,
  currentChecks,
  onSearchChange,
  onSelect,
}: {
  pluginId: string;
  servers: Server[];
  instances: PluginInstance[];
  selectedServer: string;
  search: string;
  isLoading: boolean;
  disabled?: boolean;
  currentGateway?: GatewayHealth;
  currentMetrics?: ServerRuntimeMetrics;
  currentChecks?: RuntimeCheck[];
  onSearchChange: (value: string) => void;
  onSelect: (serverId: string, preferredSection?: "instance" | "driver" | "status") => void;
}) {
  const { t } = useI18n();

  return (
    <ScopeMasterPanel
      title={t("servers.title")}
      count={servers.length}
      search={
        <IqujiInput
          disabled={disabled}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          aria-label={t("pluginWorkspace.searchServers")}
          placeholder={t("pluginWorkspace.searchServers")}
        />
      }
    >
      {isLoading ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {!isLoading && !servers.length ? (
        <IqujiEmptyState title={t("common.noData")} body={t("pluginRuntime.addServer")} />
      ) : null}
      {servers.map((server) => {
        const instance = instances.find(
          (item) => item.serverId === server.id && item.pluginId === pluginId,
        );
        const status = purposeStatus(
          aggregatePurposeState(
            pluginPurposes(
              pluginId,
              instance,
              server.id === selectedServer
                ? (currentMetrics ?? (server.health?.metrics as ServerRuntimeMetrics | undefined))
                : (server.health?.metrics as ServerRuntimeMetrics | undefined),
              currentGateway?.serverId === server.id ? currentGateway : undefined,
              server.id === selectedServer
                ? (currentChecks ?? pluginProbeChecks(server.health?.checks))
                : pluginProbeChecks(server.health?.checks),
            ),
          ),
        );

        return (
          <div key={server.id} className="ops-plugin-server-choice">
            <IqujiButton
              variant="ghost"
              className="ops-plugin-server-choice__button"
              data-active={server.id === selectedServer || undefined}
              aria-pressed={server.id === selectedServer}
              disabled={disabled}
              onClick={() => onSelect(server.id)}
            >
              <span className="ops-plugin-server-choice__copy">
                <strong>{server.name}</strong>
                <span>{server.publicHost || "—"}</span>
              </span>
              <span className="ops-plugin-server-choice__state" data-tone={status.tone}>
                {t(status.label)}
              </span>
            </IqujiButton>
            <span className="ops-plugin-server-choice__activity">
              <OperationActivityDot
                scope={{ serverId: server.id, pluginId }}
                infrastructure
                interactive={!disabled}
              />
            </span>
          </div>
        );
      })}
    </ScopeMasterPanel>
  );
}
