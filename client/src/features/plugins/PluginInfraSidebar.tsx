import {
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";

import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import type { RuntimeCheck } from "@/features/servers/api";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import {
  aggregatePurposeState,
  pluginProbeChecks,
  pluginPurposes,
  purposeStatus,
  resolvePluginTarget,
} from "./plugin-purpose";

/** 部署实例管理中的服务器筛选与状态。 */
export function PluginInfraSidebar({
  pluginId,
  servers,
  instances,
  selectedServer,
  selectedInstance,
  search,
  isLoading,
  disabled = false,
  currentMetrics,
  currentChecks,
  onSearchChange,
  onSelect,
}: {
  pluginId: string;
  servers: Server[];
  instances: PluginInstance[];
  selectedServer: string;
  selectedInstance?: string;
  search: string;
  isLoading: boolean;
  disabled?: boolean;
  currentMetrics?: ServerRuntimeMetrics;
  currentChecks?: RuntimeCheck[];
  onSearchChange: (value: string) => void;
  onSelect: (serverId: string) => void;
}) {
  const { t } = useI18n();

  return (
    <ScopeMasterPanel
      title={t("servers.title")}
      count={servers.length}
      search={
        <div className="ops-plugin-infra-search">
          <OpsIcon decorative name="search" size={14} />
          <IqujiInput
            disabled={disabled}
            value={search}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label={t("pluginWorkspace.searchServers")}
            placeholder={t("pluginWorkspace.searchServers")}
          />
        </div>
      }
    >
      {isLoading ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {!isLoading && !servers.length ? (
        <IqujiEmptyState
          title={t(search.trim() ? "pluginInfrastructure.noResults" : "common.noData")}
          body={search.trim() ? undefined : t("pluginRuntime.addServer")}
        />
      ) : null}
      {!isLoading &&
        servers.map((server) => {
          const { instance, mismatch } = resolvePluginTarget(
            instances,
            pluginId,
            server.id,
            server.id === selectedServer ? selectedInstance : undefined,
          );
          const status = purposeStatus(
            mismatch
              ? "unknown"
              : aggregatePurposeState(
                  pluginPurposes(
                    pluginId,
                    instance,
                    server.id === selectedServer
                      ? (currentMetrics ??
                          (server.health?.metrics as ServerRuntimeMetrics | undefined))
                      : (server.health?.metrics as ServerRuntimeMetrics | undefined),
                    undefined,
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
                <strong title={server.name}>{server.name}</strong>
                <span className="ops-plugin-server-choice__state" data-tone={status.tone}>
                  {t(status.label)}
                </span>
                <span className="ops-plugin-server-choice__address" title={server.publicHost}>
                  {server.publicHost || "—"}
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
