import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { ServerJenkinsAccess } from "@/features/servers/tabs/ServerJenkinsAccess";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { useOperationLogOpen } from "@/shared/ui/operation-log-drawer";
import { GatewayConsumerRoutes } from "./GatewayConsumerRoutes";
import { PluginInstances } from "./PluginInstances";
import { PluginRuntimePanel } from "./PluginRuntimePanel";
import { aggregatePurposeState, type PluginPurpose, purposeStatus } from "./plugin-purpose";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";

const instanceTitles: Record<string, OpsMessageKey> = {
  "iquops-deploy": "pluginPurpose.deployInstance",
  "iquops-tinyslb": "pluginPurpose.gatewayInstance",
  "iquops-frps": "pluginPurpose.tunnel",
  "iquops-cert": "pluginPurpose.certificate",
  "iquops-health": "pluginPurpose.monitoring",
};

/** 一个实例对应一组能力；配置和维护属于实例，能力行不创建第二套生命周期。 */
export function PluginServerInstance({
  pluginId,
  server,
  servers,
  instance,
  rows,
  metrics,
  disabled,
  initialSection,
  onInstall,
  onBuild,
  onConfigureDriver,
  onInspectEnvironment,
  onInstanceBusy,
  onRuntimeBusy,
}: {
  pluginId: string;
  server: Server;
  servers: Server[];
  instance?: PluginInstance;
  rows: PluginPurpose[];
  metrics?: ServerRuntimeMetrics;
  disabled: boolean;
  initialSection?: string;
  onInstall: () => void;
  onBuild: () => void;
  onConfigureDriver: () => void;
  onInspectEnvironment: () => void;
  onInstanceBusy: (busy: boolean) => void;
  onRuntimeBusy: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessMode, setAccessMode] = useState<"bind" | "unbind">("bind");
  const canOpenAccess =
    pluginId === "iquops-deploy" && instance?.config.role === "build" && !disabled && !accessOpen;
  useAutomationOpener(
    `server.jenkins.bind/${server.id}`,
    () => {
      setAccessMode("bind");
      setAccessOpen(true);
    },
    canOpenAccess,
  );
  useAutomationOpener(
    `server.jenkins.unbind/${server.id}`,
    () => {
      setAccessMode("unbind");
      setAccessOpen(true);
    },
    canOpenAccess,
  );
  const logOpen = useOperationLogOpen();
  usePluginDetailBusy(accessOpen, onRuntimeBusy);
  const status = purposeStatus(aggregatePurposeState(rows));
  const blocked =
    pluginId !== "iquops-health" &&
    instance?.sharedDependencies?.some((dependency) =>
      ["missing", "unavailable", "version_conflict"].includes(dependency.status),
    );
  return (
    <section className="ops-plugin-server-instance" data-ops-guide-section={initialSection}>
      {instance ? (
        <>
          <PluginInstances
            key={`${pluginId}:${server.id}`}
            pluginId={pluginId}
            serverId={server.id}
            instanceId={instance.id}
            fixedServer
            compactHeader
            heading={
              <div className="ops-plugin-server-instance__heading">
                <h2>{t(instanceTitles[pluginId] ?? "pluginPurpose.external")}</h2>
                <IqujiBadge tone={status.tone}>{t(status.label)}</IqujiBadge>
              </div>
            }
            onBusyChange={onInstanceBusy}
          />
          {blocked ? (
            <div className="ops-plugin-purpose-blocker">
              <span>{t("pluginPurpose.environmentNeeded")}</span>
              <IqujiButton
                compact
                variant="secondary"
                disabled={disabled}
                onClick={onInspectEnvironment}
              >
                {t("pluginPurpose.checkEnvironment")}
              </IqujiButton>
            </div>
          ) : null}
          {pluginId === "iquops-deploy" ? (
            <section
              className="ops-plugin-capabilities"
              aria-label={t("pluginPurpose.capabilities")}
            >
              {rows.map((row) => {
                const state = purposeStatus(row.state);
                return (
                  <div className="ops-plugin-capability" key={row.id}>
                    <span>{t(row.id === "build" ? "pluginPurpose.jenkinsBuild" : row.title)}</span>
                    <span className="ops-plugin-capability__state" data-tone={state.tone}>
                      {t(state.label)}
                    </span>
                    <div className="ops-plugin-capability__action">
                      {row.id === "build" ? (
                        instance.config.role === "build" ? (
                          <IqujiButton
                            compact
                            variant="ghost"
                            disabled={disabled}
                            data-ops-guide-open={`server.jenkins.bind/${server.id}`}
                            onClick={() => {
                              setAccessMode("bind");
                              setAccessOpen(true);
                            }}
                          >
                            {t("pluginPurpose.configureAccess")}
                          </IqujiButton>
                        ) : (
                          <IqujiButton
                            compact
                            variant="ghost"
                            disabled={disabled || rows.some((item) => item.state === "working")}
                            data-ops-guide-action="plugin.install-build"
                            data-ops-guide-role="build"
                            onClick={onBuild}
                          >
                            {t("pluginPurpose.enableBuild")}
                          </IqujiButton>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </section>
          ) : null}
          {pluginId === "iquops-tinyslb" ? (
            <>
              <PluginRuntimePanel
                kind="tinyslb"
                serverId={server.id}
                fixedServer
                compactHeader
                hideToolbar
                onInstallGateway={onConfigureDriver}
                onInspectEnvironment={onInspectEnvironment}
                onBusyChange={onRuntimeBusy}
              />
              <GatewayConsumerRoutes serverId={server.id} />
            </>
          ) : null}
        </>
      ) : (
        <div className="ops-plugin-instance-setup">
          <header className="ops-plugin-server-instance__heading">
            <h2>{t(instanceTitles[pluginId] ?? "pluginPurpose.external")}</h2>
            <IqujiBadge tone={status.tone}>{t(status.label)}</IqujiBadge>
          </header>
          <p>
            {t(
              pluginId === "iquops-tinyslb"
                ? "pluginPurpose.gatewaySetup"
                : pluginId === "iquops-deploy"
                  ? "pluginPurpose.deploySetup"
                  : pluginId === "iquops-health"
                    ? "pluginPurpose.monitoringSetup"
                    : "pluginPurpose.instanceSetup",
            )}
          </p>
          <IqujiButton
            compact
            disabled={disabled}
            onClick={onInstall}
            data-ops-guide-action="plugin.install"
            data-ops-guide-role={pluginId === "iquops-deploy" ? "runtime" : undefined}
          >
            {t(
              pluginId === "iquops-tinyslb"
                ? "pluginPurpose.enableGateway"
                : pluginId === "iquops-health" && metrics?.agent === true
                  ? "pluginPurpose.adoptMonitoring"
                  : "pluginPurpose.install",
            )}
          </IqujiButton>
        </div>
      )}
      {accessOpen ? (
        <ServerJenkinsAccess
          serverId={server.id}
          initialMode={accessMode}
          servers={servers}
          open={!logOpen}
          onOpenChange={setAccessOpen}
        />
      ) : null}
      {metrics?.ssh === false ? (
        <p className="ops-plugin-purpose-note">{t("pluginPurpose.connectionNeeded")}</p>
      ) : null}
    </section>
  );
}
