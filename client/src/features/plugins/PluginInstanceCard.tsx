import {
  IqujiBadge,
  IqujiButton,
  IqujiDialog,
  IqujiIconButton,
  IqujiPopover,
} from "@iquji-community/web-component";
import { type ReactNode, useState } from "react";
import type { PluginInstance, PluginOperation } from "@/contracts/plugins";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import {
  needsPluginAuthorization,
  pluginInstancePresentation,
} from "./plugin-instance-presentation";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";

/** 实例标题与日常动作放在同一工具栏，技术事实和维护操作按需打开。 */
export function PluginInstanceCard({
  instance,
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
  showConfigure = true,
  toolbarActions,
}: {
  instance: PluginInstance;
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
  showConfigure?: boolean;
  toolbarActions?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const [more, setMore] = useState(false);
  const [technical, setTechnical] = useState(false);
  const technicalOpen = technical && !operationId;
  usePluginDetailBusy(technicalOpen, onBusyChange);
  const reauthorize = needsPluginAuthorization(instance);
  const presentation = pluginInstancePresentation(instance, metrics);
  const monitoringNeedsEnable =
    instance.pluginId === "iquops-health" &&
    (instance.health?.runtimeKind !== "monitoring-agent" ||
      instance.health.status === "unavailable" ||
      instance.health.status === "stopped" ||
      instance.health.agentStatus === "not_installed");
  const busy = ["installing", "upgrading", "starting", "stopping", "uninstalling"].includes(
    instance.status,
  );
  useAutomationOpener(`plugin.maintenance/${instance.id}`, () => setMore(true));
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
            <h2>
              {title === instance.serverId ? (
                <RecordSnippet inline value={instance.serverId} label={t("servers.title")} />
              ) : (
                title
              )}
            </h2>
            <IqujiBadge tone={presentation.tone}>{t(presentation.label)}</IqujiBadge>
          </div>
        ) : null}
        <div className="ops-plugin-instance-detail__actions">
          {reauthorize ? (
            <IqujiButton
              compact
              disabled={busy}
              data-ops-guide-action="plugin.configure"
              onClick={() => open("configure_plugin")}
            >
              {t("pluginWorkspace.reauthorize")}
            </IqujiButton>
          ) : instance.canRetryInstall || instance.status !== "running" || monitoringNeedsEnable ? (
            <IqujiButton
              compact
              disabled={busy}
              data-ops-guide-action={instance.canRetryInstall ? "plugin.install" : "plugin.start"}
              onClick={() => open(instance.canRetryInstall ? "install_plugin" : "start_plugin")}
            >
              {t(
                instance.pluginId === "iquops-health"
                  ? "pluginPurpose.enableMonitoring"
                  : instance.canRetryInstall
                    ? "plugins.retryInstall"
                    : "plugins.start_plugin",
              )}
            </IqujiButton>
          ) : null}
          {toolbarActions}
          {!reauthorize && showConfigure && (
            <IqujiIconButton
              compact
              variant="ghost"
              label={t("pluginPurposeDetail.configure")}
              icon={<IqujiIcon decorative name="sliders-horizontal" size={16} />}
              disabled={busy}
              data-ops-guide-action="plugin.configure"
              onClick={() => open("configure_plugin")}
            />
          )}
          <OperationHistoryButton
            iconOnly
            scope={{
              serverId: instance.serverId,
              pluginId: instance.pluginId,
              instanceId: instance.id,
            }}
          />
          {hasExtension && !reauthorize ? (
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
              <IqujiButton
                compact
                variant="ghost"
                disabled={busy || reauthorize || !canUpgrade}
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
              <dd>
                v
                <RecordSnippet
                  inline
                  value={instance.version}
                  label={t("pluginPurposeDetail.version")}
                />
              </dd>
            </div>
            <div>
              <dt>{t("pluginPurposeDetail.instanceId")}</dt>
              <dd>
                <RecordSnippet
                  inline
                  value={instance.id}
                  label={t("pluginPurposeDetail.instanceId")}
                />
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
                      <RecordSnippet
                        inline
                        value={metrics.traefikImage}
                        label={t("pluginPurposeDetail.driverImage")}
                      />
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
