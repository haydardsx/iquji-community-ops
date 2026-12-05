import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useCallback, useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { useOperationLogOpen } from "@/shared/ui/operation-log-drawer";
import { SharedEnvironmentPanel, useSharedEnvironment } from "./SharedEnvironmentPanel";
import {
  type EnvironmentCapability,
  environmentStatus,
  environmentSummaryStatus,
} from "./shared-environment-presentation";

/** 日志覆盖环境时只隐藏浮层，保留服务器、资源及尚未提交的维护内容。 */
export function SharedEnvironmentDrawer({
  serverId,
  serverName,
  open,
  onClose,
  initialResource,
  onBusyChange,
}: {
  serverId: string;
  serverName?: string;
  open: boolean;
  onClose: () => void;
  initialResource?: EnvironmentCapability;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const logOpen = useOperationLogOpen();
  const [busy, setBusy] = useState(false);
  const changeBusy = useCallback(
    (value: boolean) => {
      setBusy(value);
      onBusyChange?.(value);
    },
    [onBusyChange],
  );
  return (
    <InspectorDrawer
      open={open && !logOpen}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t("environmentOverview.title")}
      description={serverName}
      size="lg"
    >
      <SharedEnvironmentPanel
        serverId={serverId}
        initialResource={initialResource}
        suspended={!open || logOpen}
        onBusyChange={changeBusy}
      />
    </InspectorDrawer>
  );
}

/** 服务器与插件共用一个环境入口和详情，不另设插件专属环境管理。 */
export function SharedEnvironmentSummary({
  serverId,
  serverName,
  requirements,
  onInspect,
  compact = true,
}: {
  serverId: string;
  serverName?: string;
  requirements?: PluginInstance["sharedDependencies"];
  onInspect?: () => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const query = useSharedEnvironment(serverId);
  const [open, setOpen] = useState(false);
  const status = query.error
    ? "unavailable"
    : environmentSummaryStatus(query.data?.resources ?? [], requirements);
  const presentation = environmentStatus(status, false, t);
  const label = status === "missing" ? t("environmentOverview.missing") : presentation.label;
  return (
    <>
      <IqujiButton
        variant="ghost"
        className={`ops-environment-entry${compact ? " ops-environment-entry--compact" : ""}`}
        data-ops-guide-action="server.shared-environment"
        data-ops-guide-server={serverId}
        aria-label={t("environmentOverview.summaryLabel", { status: label })}
        onClick={onInspect ?? (() => setOpen(true))}
      >
        <IqujiIcon decorative name="server-cog" size={17} />
        <span className="ops-environment-entry__name">{t("environmentOverview.title")}</span>
        <IqujiBadge tone={presentation.tone}>
          {query.isPending ? t("common.loading") : label}
        </IqujiBadge>
        <IqujiIcon decorative name="chevron-right" size={16} />
      </IqujiButton>
      {!onInspect ? (
        <SharedEnvironmentDrawer
          serverId={serverId}
          serverName={serverName}
          open={open}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
