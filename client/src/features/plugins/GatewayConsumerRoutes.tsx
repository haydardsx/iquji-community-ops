import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiLoadingState,
  IqujiPopover,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { workspacePages } from "@/contracts/pages";
import { errorMessage } from "@/shared/api/client";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchGatewayHealth } from "./api";
import {
  type GatewayRoute,
  gatewayConsumerLocation,
  gatewayConsumerRouteState,
  gatewayConsumerRoutes,
} from "./gateway-consumer-routes";
import "./gateway-consumer-routes.css";

const pluginNames: Record<string, OpsMessageKey> = {
  "iquops-deploy": "gatewayConsumers.deploymentPlugin",
  "iquops-frps": "gatewayConsumers.tunnelPlugin",
  "iquops-cert": "gatewayConsumers.certificatePlugin",
  "iquops-health": "gatewayConsumers.healthPlugin",
};
const purposeNames: Record<string, OpsMessageKey> = {
  "jenkins-access": "gatewayConsumers.jenkinsAccess",
  "tunnel-control": "gatewayConsumers.tunnelControl",
  "tunnel-mapping": "gatewayConsumers.tunnelMapping",
};

/** 网关只读展示消费方的已生效路由，编辑回到资源所属插件。 */
export function GatewayConsumerRoutes({ serverId }: { serverId: string }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["plugins", "gateway", serverId],
    queryFn: () => fetchGatewayHealth(serverId),
    enabled: Boolean(serverId),
    refetchInterval: 10000,
  });
  const routes = gatewayConsumerRoutes(query.data);
  return (
    <section
      className="ops-gateway-routes ops-gateway-consumers"
      aria-label={t("gatewayConsumers.title")}
    >
      <header className="ops-gateway-routes__header">
        <h2>{t("gatewayConsumers.title")}</h2>
        {query.isSuccess ? <span>{routes.length}</span> : null}
      </header>
      {query.isPending ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <div className="ops-gateway-consumers__empty">
          <RequestErrorNotice title={t("slb.loadFailed")} message={errorMessage(query.error, t)} />
          <span>{t("gatewayConsumers.readFailed")}</span>
          <IqujiButton compact variant="text" onClick={() => void query.refetch()}>
            {t("common.retry")}
          </IqujiButton>
        </div>
      ) : routes.length ? (
        <div className="ops-gateway-routes__list">
          {routes.map((route) => (
            <GatewayConsumerCard route={route} key={`${route.applicationId}:${route.id}`} />
          ))}
        </div>
      ) : (
        <p className="ops-gateway-consumers__empty">{t("gatewayConsumers.empty")}</p>
      )}
    </section>
  );
}

function GatewayConsumerCard({ route }: { route: GatewayRoute }) {
  const { t } = useI18n();
  const { consumer } = route;
  const status = gatewayConsumerRouteState(route);
  return (
    <article className="ops-gateway-route-card">
      <header className="ops-gateway-route-card__header">
        <div className="ops-gateway-consumer-source" title={t("gatewayConsumers.source")}>
          <h3>
            {t(
              consumer
                ? (pluginNames[consumer.pluginId] ?? "gatewayConsumers.externalPlugin")
                : "gatewayConsumers.unrecognized",
            )}
          </h3>
          <span>
            {t((consumer && purposeNames[consumer.kind]) ?? "gatewayConsumers.pluginRoute")}
            {consumer?.resourceName ? ` · ${consumer.resourceName}` : ""}
          </span>
        </div>
        <div className="ops-gateway-route-card__actions">
          <IqujiBadge tone={status.tone}>{t(status.key)}</IqujiBadge>
          <GatewayConsumerAction route={route} />
        </div>
      </header>
      <div className="ops-gateway-route-card__body">
        <span className="ops-gateway-consumer-label">{t("gatewayConsumers.rules")}</span>
        <div className="ops-gateway-route-card__map">
          <span>
            {route.domains
              .map((domain) => `${domain.tls ? "https" : "http"}://${domain.name}`)
              .join(" · ") || "—"}
          </span>
          <code>{route.rules.map((rule) => rule.path).join(" · ") || "—"}</code>
        </div>
      </div>
    </article>
  );
}

/** 后台探测刷新时，保留用户已打开的技术信息。 */
function GatewayConsumerAction({ route }: { route: GatewayRoute }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = gatewayConsumerLocation(route.consumer);
  return location ? (
    <IqujiIconButton
      compact
      variant="ghost"
      label={t("gatewayConsumers.openOwner")}
      icon={<IqujiIcon decorative name="external-link" size={16} />}
      onClick={() => void navigate({ to: workspacePages.plugins.path, search: location })}
    />
  ) : (
    <IqujiPopover
      align="end"
      trigger={
        <IqujiIconButton
          compact
          variant="ghost"
          label={t("pluginPurposeDetail.technical")}
          icon={<IqujiIcon decorative name="circle-info" size={16} />}
        />
      }
    >
      <dl className="ops-gateway-consumer-facts">
        <div>
          <dt>{t("gatewayConsumers.routeId")}</dt>
          <dd>
            <RecordSnippet inline value={route.id} label={t("gatewayConsumers.routeId")} />
          </dd>
        </div>
        <div>
          <dt>{t("gatewayConsumers.ownerId")}</dt>
          <dd>
            <RecordSnippet
              inline
              value={route.applicationId}
              label={t("gatewayConsumers.ownerId")}
            />
          </dd>
        </div>
        {route.consumer ? (
          <div>
            <dt>{t("gatewayConsumers.pluginId")}</dt>
            <dd>
              <RecordSnippet
                inline
                value={route.consumer.pluginId}
                label={t("gatewayConsumers.pluginId")}
              />
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{t("slb.revision")}</dt>
          <dd>
            <RecordSnippet inline value={route.revision} label={t("slb.revision")} />
          </dd>
        </div>
      </dl>
    </IqujiPopover>
  );
}
