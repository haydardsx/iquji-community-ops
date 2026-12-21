import {
  IqujiBadge,
  IqujiButton,
  IqujiDialog,
  IqujiIconButton,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchGatewayHealth, fetchPluginInstances } from "./api";
import { gatewayTargetSummary } from "./gateway-target-summary";
import { TinySLBGatewayStatus } from "./TinySLBGatewayStatus";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";
import "./gateway-driver.css";

/** 转发方案与实际路由在同一详情中维护，底层共享能力不属于驱动组件。 */
export function GatewayDriverPanel({
  server,
  metrics,
  onInstall,
  onInspectEnvironment,
  compactHeader = false,
  onBusyChange,
  operationId,
}: {
  server: Server;
  metrics: ServerRuntimeMetrics;
  onInstall?: () => void;
  onInspectEnvironment?: () => void;
  compactHeader?: boolean;
  onBusyChange?: (busy: boolean) => void;
  operationId?: string;
}) {
  const { t } = useI18n();
  const search = useSearch({ strict: false }) as { operationId?: string };
  const [showRoutes, setShowRoutes] = useState(false);
  const routesOpen = showRoutes && !operationId && !search.operationId;
  usePluginDetailBusy(routesOpen, onBusyChange);
  const instances = useQuery({
    queryKey: ["plugins", "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const instance = instances.data?.items.find(
    (item) => item.pluginId === "iquops-tinyslb" && item.serverId === server.id,
  );
  const managerReady =
    metrics.docker === true && metrics.swarm === true && metrics.swarmControlAvailable === true;
  const configured = Boolean(instance) && metrics.traefik === true;
  const gateway = useQuery({
    queryKey: ["plugins", "gateway", server.id],
    queryFn: () => fetchGatewayHealth(server.id),
    enabled: configured,
    refetchInterval: 10000,
  });
  const routes = gateway.data ? Object.values(gateway.data.status.routes) : [];
  const targets = gatewayTargetSummary(gateway.data);
  return (
    <div className="ops-gateway-driver" data-ops-guide-action="plugin.driver">
      {!compactHeader ? (
        <header className="ops-plugin-instance-detail__heading">
          <h2>{t("pluginPurposeDetail.forwardingPlan")}</h2>
          <IqujiBadge tone={configured ? "success" : "neutral"}>
            {t(configured ? "gatewayDriver.detected" : "pluginPurposeDetail.pendingConfiguration")}
          </IqujiBadge>
        </header>
      ) : null}
      <section className="ops-gateway-driver__settings">
        <div className="ops-gateway-driver__setting">
          <span>{t("pluginPurposeDetail.forwardingPlan")}</span>
          <div className="ops-gateway-driver__value">
            <span>{t("gatewayDriver.singleNode")} · Traefik</span>
            {!configured ? (
              <span className="ops-muted">
                {t(
                  managerReady
                    ? "pluginPurposeDetail.forwardingNotReady"
                    : "gatewayDriver.clusterRequired",
                )}
              </span>
            ) : null}
            {!managerReady && onInspectEnvironment ? (
              <IqujiButton compact variant="text" onClick={onInspectEnvironment}>
                {t("pluginPurposeDetail.resolveDependencies")}
              </IqujiButton>
            ) : null}
          </div>
          {onInstall ? (
            <IqujiIconButton
              compact
              variant="ghost"
              disabled={!managerReady || !instances.isSuccess}
              onClick={onInstall}
              data-ops-guide-action="plugin.install-driver"
              label={t(configured ? "gatewayDriver.changePlan" : "gatewayDriver.configurePlan")}
              icon={<IqujiIcon decorative name="pencil" size={16} />}
            />
          ) : null}
        </div>
        <div className="ops-gateway-driver__setting">
          <span>{t("pluginPurposeDetail.routeDetails")}</span>
          {configured && gateway.isSuccess ? (
            <span>
              {t("pluginPurposeDetail.routeCount", { count: routes.length })} ·{" "}
              {t("pluginPurposeDetail.healthyTargets", {
                healthy: targets.healthy,
                total: targets.total,
              })}
            </span>
          ) : (
            <span className="ops-muted">{t("pluginPurposeDetail.notRead")}</span>
          )}
          <IqujiIconButton
            compact
            variant="ghost"
            disabled={!configured}
            onClick={() => setShowRoutes(true)}
            data-ops-guide-action="plugin.gateway-health"
            label={t("pluginPurposeDetail.viewRoutes")}
            icon={<IqujiIcon decorative name="chevron-right" size={16} />}
          />
        </div>
      </section>
      {!compactHeader ? (
        <OperationHistoryButton
          iconOnly
          scope={{ serverId: server.id, pluginId: "iquops-tinyslb" }}
        />
      ) : null}
      {instances.error ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(instances.error, t)}
        />
      ) : null}
      {configured && (gateway.error || gateway.data?.status.lastError) ? (
        <RequestErrorNotice
          title={t("slb.loadFailed")}
          message={
            gateway.error ? errorMessage(gateway.error, t) : (gateway.data?.status.lastError ?? "")
          }
        />
      ) : null}
      <IqujiDialog
        open={routesOpen}
        onOpenChange={setShowRoutes}
        title={t("pluginPurposeDetail.routeDetails")}
        closeLabel={t("common.close")}
        size="lg"
        width="min(94vw, 1080px)"
      >
        {routesOpen ? (
          <TinySLBGatewayStatus
            gateways={[server]}
            serverId={server.id}
            fixedServer
            compactHeader
            hideToolbar
          />
        ) : null}
      </IqujiDialog>
      {!compactHeader ? (
        <details className="ops-plugin-technical-details">
          <summary>{t("pluginPurposeDetail.technical")}</summary>
          <dl className="ops-plugin-detail-facts">
            <div>
              <dt>{t("pluginPurposeDetail.driver")}</dt>
              <dd>Traefik</dd>
            </div>
            <div>
              <dt>{t("pluginPurposeDetail.driverImage")}</dt>
              <dd>
                <code>{typeof metrics.traefikImage === "string" ? metrics.traefikImage : "—"}</code>
              </dd>
            </div>
          </dl>
          <p className="ops-gateway-driver__note">{t("gatewayDriver.atomicHint")}</p>
        </details>
      ) : null}
    </div>
  );
}
