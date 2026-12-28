import { IqujiIconButton } from "@iquji-community/web-component";
import { useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import { MonitoringAgentRebind } from "@/features/monitoring/MonitoringAgentRebind";
import { CertificateHandover } from "@/features/plugins/CertificateHandover";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { needsPluginAuthorization } from "./plugin-instance-presentation";

/** 将需要选择目标的历史维护动作放在左栏插件标题旁。 */
export function PluginSidebarMaintenanceActions({
  instance,
  serverName,
}: {
  instance: PluginInstance;
  serverName: string;
}) {
  const { t } = useI18n();
  const [maintenance, setMaintenance] = useState<"monitoring" | "certificate">();
  const busy = ["installing", "upgrading", "starting", "stopping", "uninstalling"].includes(
    instance.status,
  );
  const reauthorize = needsPluginAuthorization(instance);
  const canHandover =
    instance.pluginId === "iquops-cert" &&
    !reauthorize &&
    !instance.canRetryInstall &&
    instance.status === "running";
  useAutomationScope(
    "plugin-sidebar-maintenance",
    instance.serverId,
    "instances",
    undefined,
    undefined,
    {
      instanceId: instance.id,
      pluginId: instance.pluginId,
    },
  );
  useAutomationOpener(
    `certificate.handover.preview/${instance.serverId}`,
    () => setMaintenance("certificate"),
    canHandover && !maintenance && !busy,
  );
  return (
    <>
      {instance.pluginId === "iquops-health" ? (
        <IqujiIconButton
          compact
          variant="ghost"
          label={t("monitoringRebind.title")}
          icon={<OpsIcon decorative name="link" size={16} />}
          disabled={busy || reauthorize}
          data-ops-guide-action="monitoring.rebind"
          data-ops-guide-server={instance.serverId}
          data-ops-guide-instance={instance.id}
          onClick={() => setMaintenance("monitoring")}
        />
      ) : null}
      {instance.pluginId === "iquops-cert" ? (
        <IqujiIconButton
          compact
          variant="ghost"
          label={t("certificateHandover.title")}
          icon={<OpsIcon decorative name="shield" size={16} />}
          disabled={busy || !canHandover}
          aria-description={!canHandover ? t("certificateHandover.startInstance") : undefined}
          data-ops-guide-action="certificate.handover.preview"
          data-ops-guide-open={`certificate.handover.preview/${instance.serverId}`}
          data-ops-guide-server={instance.serverId}
          data-ops-guide-instance={instance.id}
          onClick={() => setMaintenance("certificate")}
        />
      ) : null}
      {maintenance === "monitoring" ? (
        <MonitoringAgentRebind
          serverId={instance.serverId}
          onClose={() => setMaintenance(undefined)}
        />
      ) : null}
      {maintenance === "certificate" ? (
        <CertificateHandover
          instance={instance}
          serverName={serverName}
          onClose={() => setMaintenance(undefined)}
        />
      ) : null}
    </>
  );
}
