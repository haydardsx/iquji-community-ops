import {
  IqujiButton,
  IqujiEmptyState,
  IqujiField,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { fetchServerHealth, fetchServers, probeServerRuntime } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { GatewayDriverPanel } from "./GatewayDriverPanel";
import { RuntimeComponentManager } from "./RuntimeComponentManager";
import "./plugin-runtime.css";

export function PluginRuntimePanel({
  kind,
  serverId,
  fixedServer = false,
  deploymentRole,
  heading,
  onInstallGateway,
  onInspectEnvironment,
  hideToolbar = false,
  compactHeader = false,
  onBusyChange,
}: {
  kind: "tinyslb" | "health" | "deploy";
  serverId?: string;
  fixedServer?: boolean;
  deploymentRole?: "runtime" | "build";
  heading?: ReactNode;
  onInstallGateway?: () => void;
  onInspectEnvironment?: () => void;
  hideToolbar?: boolean;
  compactHeader?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const [selected, setSelected] = useState(serverId ?? "");
  useEffect(() => {
    setSelected(serverId ?? "");
  }, [serverId]);
  const [probing, setProbing] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const items = servers.data?.items ?? [];
  const requested = selected || serverId;
  const current = requested ? items.find((item) => item.id === requested) : undefined;
  const health = useQuery({
    queryKey: ["server-health", current?.id],
    queryFn: () => fetchServerHealth(current?.id ?? ""),
    enabled: Boolean(current),
    refetchInterval: 15000,
  });
  const refresh = () => {
    for (const key of [
      "server-health",
      "servers",
      "monitoring-swarm",
      "monitoring-agents",
      "monitoring-servers",
      "plugins",
      "shared-environment",
    ])
      void client.invalidateQueries({ queryKey: [key] });
  };
  if (servers.isPending) return <IqujiLoadingState label={t("pluginRuntime.loading")} />;
  return (
    <section className="ops-stack">
      {!hideToolbar ? (
        <div
          className={`ops-plugin-runtime-toolbar${fixedServer ? " ops-plugin-runtime-toolbar--fixed" : ""}`}
        >
          {heading ? <div className="ops-plugin-runtime-toolbar__heading">{heading}</div> : null}
          {!fixedServer ? (
            <IqujiField label={t("pluginRuntime.server")}>
              <IqujiSelect
                value={current?.id ?? null}
                options={items.map((item) => ({ value: item.id, label: item.name }))}
                onValueChange={(value) => {
                  setSelected(value ?? "");
                  setFailure(undefined);
                }}
                data-ops-guide-field="plugin.serverId"
              />
            </IqujiField>
          ) : null}
          <IqujiButton
            compact={Boolean(heading)}
            variant="secondary"
            iconStart={heading ? <IqujiIcon decorative name="refresh" size={14} /> : undefined}
            loading={probing}
            disabled={!current}
            onClick={async () => {
              if (!current) return;
              setProbing(true);
              setFailure(undefined);
              try {
                await probeServerRuntime(current.id);
                refresh();
              } catch (error) {
                setFailure(error);
              } finally {
                setProbing(false);
              }
            }}
          >
            {t("servers.reprobe")}
          </IqujiButton>
        </div>
      ) : null}
      {servers.error || health.error || failure ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(servers.error ?? health.error ?? failure, t)}
        />
      ) : null}
      {current && kind === "tinyslb" ? (
        <GatewayDriverPanel
          server={current}
          metrics={
            (health.data?.serverHealth?.metrics ??
              current.health?.metrics ??
              {}) as ServerRuntimeMetrics
          }
          onInstall={onInstallGateway}
          onInspectEnvironment={onInspectEnvironment}
          compactHeader={compactHeader}
          onBusyChange={onBusyChange}
        />
      ) : current ? (
        <RuntimeComponentManager
          key={`${kind}:${current.id}`}
          scope={kind === "health" ? "health" : "deploy"}
          deploymentRole={deploymentRole}
          compactHeader={compactHeader}
          onBusyChange={onBusyChange}
          server={current}
          metrics={
            (health.data?.serverHealth?.metrics ??
              current.health?.metrics ??
              {}) as ServerRuntimeMetrics
          }
          onRefresh={refresh}
        />
      ) : (
        <IqujiEmptyState
          title={t(
            requested
              ? "pluginRuntime.serverMissing"
              : items.length
                ? "pluginRuntime.chooseServer"
                : "pluginRuntime.noServers",
          )}
          body={t(items.length ? "pluginRuntime.chooseServer" : "pluginRuntime.addServer")}
        />
      )}
    </section>
  );
}
