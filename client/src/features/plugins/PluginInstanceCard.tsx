import {
  IqujiBadge,
  IqujiButton,
  IqujiDialog,
  IqujiIconButton,
  IqujiPopover,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { type ReactNode, useState } from "react";
import type { PluginInstance, PluginOperation } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { MonitoringAgentRebind } from "@/features/monitoring/MonitoringAgentRebind";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { CertificateHandover } from "./CertificateHandover";
import { pluginInstancePresentation } from "./plugin-instance-presentation";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";

/** 实例标题与日常动作放在同一工具栏，技术事实和维护操作按需打开。 */
export function PluginInstanceCard({
  instance,
  serverName,
  title,
  heading,
  metrics,
  compactHeader,
  selected,
  canUpgrade,
  hasExtension,
  onOperation,
  onExtension,
  operationId,
  onBusyChange,
}: {
  instance: PluginInstance;
  serverName: string;
  title: string;
  heading?: ReactNode;
  metrics?: ServerRuntimeMetrics;
  compactHeader?: boolean;
  selected?: boolean;
  canUpgrade: boolean;
  hasExtension: boolean;
  onOperation: (action: PluginOperation["action"], instance: PluginInstance) => void;
  onExtension: () => void;
  operationId?: string;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const [more, setMore] = useState(false);
  const [technical, setTechnical] = useState(false);
  const [maintenance, setMaintenance] = useState<"monitoring" | "certificate">();
  const technicalOpen = technical && !operationId;
  usePluginDetailBusy(technicalOpen || Boolean(maintenance), onBusyChange);
  const presentation = pluginInstancePresentation(instance, metrics);
  const busy = ["installing", "upgrading", "starting", "stopping", "uninstalling"].includes(
    instance.status,
  );
  const canHandover =
    instance.pluginId === "iquops-cert" &&
    !instance.canRetryInstall &&
    instance.status === "running";
  const openMaintenance = (kind: "monitoring" | "certificate") => {
    setMore(false);
    setMaintenance(kind);
  };
  useAutomationOpener(`plugin.maintenance/${instance.id}`, () => setMore(true), !maintenance);
  useAutomationOpener(
    `certificate.handover.preview/${instance.serverId}`,
    () => openMaintenance("certificate"),
    canHandover && !maintenance && !busy,
  );
  const open = (action: PluginOperation["action"]) => {
    setMore(false);
    onOperation(action, instance);
  };
  return (
    <article
      className="ops-plugin-instance-detail"
      data-ops-guide-object={instance.id}
      data-selected={selected || undefined}
    >
      <header className="ops-plugin-instance-detail__toolbar">
        {heading ? (
          <div className="ops-plugin-instance-detail__heading">{heading}</div>
        ) : !compactHeader ? (
          <div className="ops-plugin-instance-detail__heading">
            <h2>{title}</h2>
            <IqujiBadge tone={presentation.tone}>{t(presentation.label)}</IqujiBadge>
          </div>
        ) : null}
        <div className="ops-plugin-instance-detail__actions">
          {instance.canRetryInstall ||
          instance.status !== "running" ||
          (instance.pluginId === "iquops-health" &&
            instance.health?.runtimeKind !== "monitoring-agent") ? (
            <IqujiButton
              compact
              disabled={busy}
              data-ops-guide-action={instance.canRetryInstall ? "plugin.install" : "plugin.start"}
              onClick={() => open(instance.canRetryInstall ? "install_plugin" : "start_plugin")}
            >
              {t(
                instance.canRetryInstall
                  ? "plugins.retryInstall"
                  : instance.pluginId === "iquops-health" &&
                      instance.health?.runtimeKind !== "monitoring-agent"
                    ? "pluginPurpose.adoptMonitoring"
                    : "plugins.start_plugin",
              )}
            </IqujiButton>
          ) : null}
          <IqujiIconButton
            compact
            variant="ghost"
            label={t("pluginPurposeDetail.configure")}
            icon={<IqujiIcon decorative name="sliders-horizontal" size={16} />}
            disabled={busy}
            data-ops-guide-action="plugin.configure"
            onClick={() => open("configure_plugin")}
          />
          <OperationHistoryButton
            iconOnly
            scope={{
              serverId: instance.serverId,
              pluginId: instance.pluginId,
              instanceId: instance.id,
            }}
          />
          {hasExtension ? (
            <IqujiButton
              compact
              variant="secondary"
              data-ops-guide-action="plugin.extension"
              onClick={onExtension}
            >
              {t("plugins.extension")}
            </IqujiButton>
          ) : null}
          <IqujiPopover
            open={more && !operationId}
            onOpenChange={setMore}
            align="end"
            popupClassName="ops-plugin-maintenance-menu"
            trigger={
              <IqujiIconButton
                compact
                variant="ghost"
                label={t("common.actions")}
                icon={<IqujiIcon decorative name="more" size={16} />}
                data-ops-guide-menu="plugin.maintenance"
              />
            }
          >
            <div
              className="ops-plugin-maintenance-menu__items"
              data-ops-guide-instance-actions={instance.id}
            >
              <IqujiButton
                compact
                variant="ghost"
                data-ops-guide-action="plugin.technical"
                onClick={() => {
                  setMore(false);
                  setTechnical(true);
                }}
              >
                {t("pluginPurposeDetail.technical")}
              </IqujiButton>
              {instance.pluginId === "iquops-health" ? (
                <IqujiButton
                  compact
                  variant="ghost"
                  disabled={busy}
                  data-ops-guide-action="monitoring.rebind"
                  data-ops-guide-server={instance.serverId}
                  data-ops-guide-instance={instance.id}
                  onClick={() => openMaintenance("monitoring")}
                >
                  {t("monitoringRebind.title")}
                </IqujiButton>
              ) : null}
              {instance.pluginId === "iquops-cert" ? (
                <IqujiButton
                  compact
                  variant="ghost"
                  disabled={busy || !canHandover}
                  title={!canHandover ? t("certificateHandover.startInstance") : undefined}
                  data-ops-guide-action="certificate.handover.preview"
                  data-ops-guide-open={`certificate.handover.preview/${instance.serverId}`}
                  data-ops-guide-server={instance.serverId}
                  data-ops-guide-instance={instance.id}
                  onClick={() => openMaintenance("certificate")}
                >
                  {t("certificateHandover.title")}
                </IqujiButton>
              ) : null}
              <IqujiButton
                compact
                variant="ghost"
                disabled={busy || !canUpgrade}
                data-ops-guide-action="plugin.upgrade"
                onClick={() => open("upgrade_plugin")}
              >
                {t("pluginRuntime.upgrade")}
              </IqujiButton>
              {instance.status === "running" ? (
                <IqujiButton
                  compact
                  variant="ghost"
                  disabled={busy}
                  data-ops-guide-action="plugin.stop"
                  onClick={() => open("stop_plugin")}
                >
                  {t("plugins.stop_plugin")}
                </IqujiButton>
              ) : null}
              <IqujiButton
                compact
                variant="ghost"
                disabled={busy}
                data-ops-guide-action="plugin.uninstall"
                onClick={() => open("uninstall_plugin")}
              >
                {t("plugins.uninstall_plugin")}
              </IqujiButton>
            </div>
          </IqujiPopover>
        </div>
      </header>
      {maintenance === "monitoring" ? (
        <MonitoringAgentRebind
          serverId={instance.serverId}
          onClose={() => setMaintenance(undefined)}
        />
      ) : maintenance === "certificate" ? (
        <CertificateHandover
          instance={instance}
          serverName={serverName}
          onClose={() => setMaintenance(undefined)}
        />
      ) : null}
      <IqujiDialog
        open={technicalOpen}
        onOpenChange={setTechnical}
        title={t("pluginPurposeDetail.technical")}
        closeLabel={t("common.close")}
        size="md"
        layout="compact"
        width="min(92vw, 580px)"
        actions={
          <div className="ops-dialog-actions">
            <IqujiButton
              variant="secondary"
              style={{ width: "auto", flex: "0 0 auto" }}
              onClick={() => setTechnical(false)}
            >
              {t("common.close")}
            </IqujiButton>
          </div>
        }
      >
        {technicalOpen ? (
          <dl className="ops-plugin-detail-facts">
            <div>
              <dt>{t("pluginPurposeDetail.version")}</dt>
              <dd>v{instance.version}</dd>
            </div>
            <div>
              <dt>{t("pluginPurposeDetail.instanceId")}</dt>
              <dd>
                <code>{instance.id}</code>
              </dd>
            </div>
            <div>
              <dt>{t("slb.lastChecked")}</dt>
              <dd>
                {instance.checkedAt
                  ? new Date(instance.checkedAt).toLocaleString(locale)
                  : t("pluginRuntime.notChecked")}
              </dd>
            </div>
            <div>
              <dt>{t("pluginPurposeDetail.grants")}</dt>
              <dd>
                {t("pluginInfrastructure.permissionCount", {
                  count: String(instance.permissions.length),
                })}
              </dd>
            </div>
            {instance.pluginId === "iquops-tinyslb" ? (
              <>
                <div>
                  <dt>{t("pluginPurposeDetail.driver")}</dt>
                  <dd>{String(instance.config.driver ?? "Traefik")}</dd>
                </div>
                {typeof metrics?.traefikImage === "string" ? (
                  <div>
                    <dt>{t("pluginPurposeDetail.driverImage")}</dt>
                    <dd>
                      <code>{metrics.traefikImage}</code>
                    </dd>
                  </div>
                ) : null}
              </>
            ) : null}
          </dl>
        ) : null}
      </IqujiDialog>
    </article>
  );
}
