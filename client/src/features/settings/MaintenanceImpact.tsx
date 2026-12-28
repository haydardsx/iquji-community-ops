import { operationErrorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import type { DataMaintenanceAction, DataMaintenancePreview } from "./api";
import { MaintenanceCounts } from "./MaintenanceCounts";

const scopeNotice =
  "仅清理本机控制面数据，不会卸载或删除远端 Docker、Swarm、Traefik、Jenkins、环境或应用资源。";

export function MaintenanceNotice({
  action,
  warnings,
}: {
  action: DataMaintenanceAction;
  warnings: string[];
}) {
  const { t, locale } = useI18n();
  const reset = action === "factory_reset";
  // 预检的固定范围提示已合入确认文案，其他告警仍随正文展示。
  const messages = warnings
    .filter((warning) => warning && warning !== scopeNotice)
    .map((warning) => operationErrorMessage(warning, undefined, t));
  const description = [
    t(reset ? "maintenance.factoryResetBannerDesc" : "maintenance.clearLogsBannerDesc"),
    ...new Set(messages),
  ].join(locale === "zh-CN" ? "" : " ");

  return (
    <div className="ops-maintenance-notice" data-action={action} role="alert">
      <OpsIcon decorative name={reset ? "shield-alert" : "circle-alert"} size={18} />
      <div>
        <strong>
          {t(reset ? "maintenance.factoryResetBannerTitle" : "maintenance.clearLogsBannerTitle")}
        </strong>
        <p>{description}</p>
      </div>
    </div>
  );
}

/** 只展示当前预检返回的非零项，日志与重置的重点分别是清除项和保留项。 */
export function MaintenanceImpact({ preview }: { preview: DataMaintenancePreview }) {
  const { t } = useI18n();
  const reset = preview.action === "factory_reset";
  return (
    <>
      <MaintenanceCounts
        counts={preview.deleteCounts}
        title={t("maintenance.deleteCountsTitle")}
        emptyLabel={t("maintenance.noRecordsAffected")}
        kind="clear"
        reset={reset}
        hint={t(reset ? "maintenance.resetHint" : "maintenance.deleteHint")}
      />
      <MaintenanceCounts
        counts={preview.preserveCounts}
        title={t("maintenance.preserveCountsTitle")}
        emptyLabel={null}
        kind="keep"
        reset={reset}
        hint={t(reset ? "maintenance.keepResetHint" : "maintenance.keepHint")}
      />
    </>
  );
}
