import { IqujiButton, IqujiDiagnosticBanner, IqujiTag } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import type { ApplicationDeploymentConfig, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { FieldHelp } from "@/shared/ui/field-help";

/** 运行服务页签顶部「部署编排」只读概览分区（使用 community-web 设置列表）。 */
export function ApplicationRuntimeOverview({
  config,
  servers,
  disabled,
  onEdit,
}: {
  config: ApplicationDeploymentConfig;
  servers: Server[];
  disabled: boolean;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const manager = servers.find((s) => s.id === config.deploymentManagerServerId);
  const managerMetrics = manager?.health?.metrics as ServerRuntimeMetrics | undefined;
  const managerReady =
    managerMetrics?.swarm === true && managerMetrics?.swarmControlAvailable === true;
  const eligibleIds = config.placement?.eligibleServerIds ?? [];
  const eligibleServers = servers.filter((s) => eligibleIds.includes(s.id));
  const overlayNetwork = config.swarmRuntime?.overlayNetwork?.trim();

  return (
    <section className="iquji-settings-section" aria-label={t("projects.placementTitle")}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-label-with-help">
            <span>{t("projects.placementTitle")}</span>
            <FieldHelp label={t("projects.placementTitle")} help={t("projects.placementDesc")} />
          </h2>
        </div>
        <div className="iquji-settings-section__actions">
          <IqujiButton
            compact
            variant="secondary"
            iconStart={<IqujiIcon decorative name="pencil" size={14} />}
            disabled={disabled}
            onClick={onEdit}
          >
            {t("projects.editPlacementAndServices")}
          </IqujiButton>
        </div>
      </header>
      {disabled ? (
        <div className="ops-overview-banner-gap">
          <IqujiDiagnosticBanner
            compact
            tone="warning"
            title={t("projects.saveBeforeOtherTabEdit")}
          />
        </div>
      ) : null}
      <div className="iquji-settings-section__rows ops-overview-rows">
        <div className="iquji-settings-row">
          <div className="iquji-settings-row__copy">
            <span className="iquji-settings-row__label">{t("projects.deploymentManager")}</span>
          </div>
          <div className="iquji-settings-row__control ops-overview-row__value">
            {manager ? (
              <span className="ops-overview-inline-meta">
                <span>{manager.name}</span>
                <IqujiTag size="sm" tone={managerReady ? "success" : "warning"}>
                  {t(managerReady ? "state.ready" : "projects.managerUnavailable")}
                </IqujiTag>
              </span>
            ) : (
              <span className="ops-muted">{t("projects.serverNone")}</span>
            )}
          </div>
        </div>
        <div className="iquji-settings-row">
          <div className="iquji-settings-row__copy">
            <span className="iquji-settings-row__label">{t("projects.allowedDeployServers")}</span>
          </div>
          <div className="iquji-settings-row__control ops-overview-row__value">
            {eligibleServers.length ? (
              <span className="ops-overview-inline-meta">
                {eligibleServers.map((server) => (
                  <IqujiTag key={server.id} size="sm" tone="neutral">
                    {server.name}
                  </IqujiTag>
                ))}
              </span>
            ) : (
              <span className="ops-muted">{t("projects.eligibleServersAll")}</span>
            )}
          </div>
        </div>
        <div className="iquji-settings-row">
          <div className="iquji-settings-row__copy">
            <span className="iquji-settings-row__label">{t("projects.overlayNetwork")}</span>
          </div>
          <div className="iquji-settings-row__control ops-overview-row__value">
            {overlayNetwork ? (
              <code className="ops-overview-code">{overlayNetwork}</code>
            ) : (
              <span className="ops-muted">{t("projects.defaultNetwork")}</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
