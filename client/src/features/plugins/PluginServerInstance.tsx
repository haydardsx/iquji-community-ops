import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useEffect, useRef, useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { ServerJenkinsAccess } from "@/features/servers/tabs/ServerJenkinsAccess";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { useOperationLogOpen } from "@/shared/ui/operation-log-drawer";
import { PluginInstances } from "./PluginInstances";
import {
  aggregatePurposeState,
  type PluginPurpose,
  type PluginPurposeState,
  purposeStatus,
} from "./plugin-purpose";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";

const instanceTitles: Record<string, OpsMessageKey> = {
  "iquops-deploy": "pluginPurpose.deployInstance",
  "iquops-frps": "pluginPurpose.tunnel",
  "iquops-cert": "pluginPurpose.certificate",
  "iquops-health": "pluginPurpose.monitoring",
};

const capabilityHints: Record<Exclude<PluginPurposeState, "ready">, OpsMessageKey> = {
  idle: "pluginInfrastructure.standby",
  missing: "pluginInfrastructure.buildDisabled",
  pending: "pluginInfrastructure.pending",
  failed: "pluginInfrastructure.failed",
  stopped: "pluginInfrastructure.stopped",
  unknown: "pluginInfrastructure.unknown",
  working: "pluginInfrastructure.working",
};

function capabilityHint(row: PluginPurpose): OpsMessageKey {
  if (row.state === "ready")
    return row.id === "build"
      ? "pluginInfrastructure.buildReady"
      : "pluginInfrastructure.runtimeReady";
  if (row.state === "missing" && row.id !== "build") return "pluginInfrastructure.notInstalled";
  return capabilityHints[row.state];
}

/** 同一实例的运行和构建能力共用配置、授权与维护流程。 */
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
  onBuild?: () => void;
  onInspectEnvironment: () => void;
  onInstanceBusy: (busy: boolean) => void;
  onRuntimeBusy: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const capability = useRef<HTMLElement>(null);
  const instanceId = instance?.id;
  useEffect(() => {
    if ((initialSection === "build" || initialSection === "jenkins-access") && instanceId) {
      capability.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [initialSection, instanceId]);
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
  const heading = (
    <div className="ops-plugin-server-instance__heading">
      <h3>{t(instanceTitles[pluginId] ?? "pluginPurpose.external")}</h3>
      <IqujiBadge className="ops-plugin-infra-status" tone={status.tone}>
        {t(status.label)}
      </IqujiBadge>
    </div>
  );
  const buildEnabled = instance?.config.role === "build";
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
            heading={heading}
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
                  <article
                    className="ops-plugin-capability"
                    key={row.id}
                    ref={row.id === "build" ? capability : null}
                  >
                    <header>
                      <h4>{t(row.id === "build" ? "pluginPurpose.jenkinsBuild" : row.title)}</h4>
                      <IqujiBadge tone={state.tone}>{t(state.label)}</IqujiBadge>
                    </header>
                    <div className="ops-plugin-capability__action">
                      <span>{t(capabilityHint(row))}</span>
                      {row.id === "build" ? (
                        buildEnabled ? (
                          <IqujiButton
                            compact
                            variant="secondary"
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
                            variant="secondary"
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
                  </article>
                );
              })}
            </section>
          ) : null}
        </>
      ) : (
        <div className="ops-plugin-instance-setup">
          {heading}
          <p>
            {t(
              pluginId === "iquops-deploy"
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
              pluginId === "iquops-health"
                ? "pluginPurpose.enableMonitoring"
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
