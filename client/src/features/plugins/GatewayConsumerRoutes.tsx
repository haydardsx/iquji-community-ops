import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiLoadingState,
  IqujiPopover,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { workspacePages } from "@/contracts/pages";
import { errorMessage } from "@/shared/api/client";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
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
  const columns = useMemo<IqujiDataTableColumn<GatewayRoute>[]>(
    () => [
      {
        id: "consumer",
        header: t("gatewayConsumers.source"),
        cell: ({ row: { original: route } }) => (
          <div className="ops-gateway-consumer-copy">
            <strong>
              {t(
                route.consumer
                  ? (pluginNames[route.consumer.pluginId] ?? "gatewayConsumers.externalPlugin")
                  : "gatewayConsumers.unrecognized",
              )}
            </strong>
            {route.consumer ? (
              <small>
                {t(purposeNames[route.consumer.kind] ?? "gatewayConsumers.pluginRoute")}
                {route.consumer.resourceName ? ` · ${route.consumer.resourceName}` : ""}
              </small>
            ) : null}
          </div>
        ),
      },
      {
        id: "rules",
        header: t("gatewayConsumers.rules"),
        cell: ({ row: { original: route } }) => (
          <div className="ops-gateway-consumer-copy">
            <span>
              {route.domains
                .map((domain) => `${domain.tls ? "https" : "http"}://${domain.name}`)
                .join(" · ") || "—"}
            </span>
            <small>{route.rules.map((rule) => rule.path).join(" · ") || "—"}</small>
          </div>
        ),
      },
      {
        id: "status",
        header: t("gatewayConsumers.status"),
        cell: ({ row: { original } }) => {
          const status = gatewayConsumerRouteState(original);
          return <IqujiBadge tone={status.tone}>{t(status.key)}</IqujiBadge>;
        },
      },
      {
        id: "actions",
        header: "",
        size: 40,
        cell: GatewayConsumerActionCell,
      },
    ],
    [t],
  );
  return (
    <section className="ops-gateway-consumers">
      <header>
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
        <IqujiDataTable
          label={t("gatewayConsumers.title")}
          columns={columns}
          data={routes}
          rowKey={(route) => `${route.applicationId}:${route.id}`}
        />
      ) : (
        <p className="ops-gateway-consumers__empty">{t("gatewayConsumers.empty")}</p>
      )}
    </section>
  );
}

/** 保持动作单元格身份稳定，后台探测刷新时不关闭正在查看的技术信息。 */
function GatewayConsumerActionCell({
  row: { original: route },
}: {
  row: { original: GatewayRoute };
}) {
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
            <code>{route.id}</code>
          </dd>
        </div>
        <div>
          <dt>{t("gatewayConsumers.ownerId")}</dt>
          <dd>
            <code>{route.applicationId}</code>
          </dd>
        </div>
        {route.consumer ? (
          <div>
            <dt>{t("gatewayConsumers.pluginId")}</dt>
            <dd>
              <code>{route.consumer.pluginId}</code>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{t("slb.revision")}</dt>
          <dd>
            <code>{route.revision}</code>
          </dd>
        </div>
      </dl>
    </IqujiPopover>
  );
}
