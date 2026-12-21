import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiField,
  IqujiSelect,
  IqujiTag,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import type { GatewayHealth } from "@/contracts/gateway";
import type { Server } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { fetchGatewayHealth } from "./api";

type Target = GatewayHealth["status"]["routes"][string]["targets"][number];

/** 网关状态视图：将顶部标题、驱动标签、核验时间与刷新操作收拢至一行，直接展示路由表格而不再套嵌外框。 */
export function TinySLBGatewayStatus({
  gateways,
  serverId,
  fixedServer = false,
  heading,
  compactHeader = false,
  hideToolbar = false,
  applicationId,
  routeId,
}: {
  gateways: Server[];
  serverId?: string;
  fixedServer?: boolean;
  heading?: ReactNode;
  compactHeader?: boolean;
  hideToolbar?: boolean;
  applicationId?: string;
  routeId?: string;
}) {
  const { t, locale } = useI18n();
  const [selected, setSelected] = useState(serverId ?? "");
  useEffect(() => setSelected(serverId ?? ""), [serverId]);
  const current = selected ? gateways.find((server) => server.id === selected) : gateways[0];
  const query = useQuery({
    queryKey: ["plugins", "gateway", current?.id],
    queryFn: () => fetchGatewayHealth(current?.id ?? ""),
    enabled: Boolean(current),
    refetchInterval: 10000,
  });
  const columns: IqujiDataTableColumn<Target>[] = [
    {
      id: "probe",
      header: t("pluginRuntime.probe"),
      cell: ({ row: { original } }) => (
        <div className="ops-slb-row__copy">
          <code>{original.health.path || "—"}</code>
          <small>{original.health.statusCodes?.join(", ") || "—"}</small>
        </div>
      ),
    },
    {
      accessorKey: "slotKey",
      header: t("slb.targets"),
      cell: ({ row: { original } }) => (
        <div className="ops-slb-row__copy">
          <strong>{original.slotKey}</strong>
          <small>{original.id.slice(0, 16)}</small>
        </div>
      ),
    },
    {
      id: "address",
      header: t("slb.address"),
      cell: ({ row: { original } }) => (
        <code>
          {original.address}:{original.port}
        </code>
      ),
    },
    {
      accessorKey: "generation",
      header: t("slb.generation"),
      cell: ({ row }) => row.original.generation || "—",
    },
    {
      id: "state",
      header: t("slb.state"),
      cell: ({ row: { original } }) => (
        <div className="ops-slb-state-cell">
          <IqujiBadge
            tone={
              !original.observation
                ? "neutral"
                : original.observation.healthy
                  ? "success"
                  : "danger"
            }
          >
            {t(
              !original.observation
                ? "slb.pending"
                : original.observation.healthy
                  ? "slb.healthy"
                  : "slb.unhealthy",
            )}
          </IqujiBadge>
          <small>
            {t(
              original.state === "draining"
                ? "pluginRuntime.draining"
                : original.state === "active" && original.observation?.healthy
                  ? "pluginRuntime.accepting"
                  : "pluginRuntime.notReceiving",
            )}
          </small>
        </div>
      ),
    },
  ];
  const routeEntries = Object.values(query.data?.status.routes ?? {}).filter(
    (route) =>
      (!applicationId || route.applicationId === applicationId) &&
      (!routeId || route.id === routeId),
  );

  return (
    <div className="ops-slb-workspace">
      <div className="ops-slb-toolbar">
        <div className="ops-slb-toolbar__heading">
          {!compactHeader ? heading : null}
          {query.data ? (
            <strong>{t("pluginPurposeDetail.routeCount", { count: routeEntries.length })}</strong>
          ) : null}
          {current && query.data ? (
            <div className="ops-slb-summary">
              {!compactHeader ? (
                <IqujiTag size="sm" tone="neutral">
                  {query.data.status.driver}
                </IqujiTag>
              ) : null}
              <span>
                {t("slb.lastChecked")} · {new Date(query.data.checkedAt).toLocaleString(locale)}
              </span>
            </div>
          ) : null}
          {!fixedServer ? (
            <div className="ops-slb-toolbar__server">
              <IqujiField label={t("slb.gatewayServer")}>
                <IqujiSelect
                  value={current?.id ?? null}
                  options={gateways.map((server) => ({ value: server.id, label: server.name }))}
                  onValueChange={(value) => setSelected(value ?? "")}
                />
              </IqujiField>
            </div>
          ) : null}
        </div>
        {!hideToolbar ? (
          <IqujiButton
            compact
            variant="secondary"
            iconStart={<IqujiIcon decorative name="refresh" size={14} />}
            data-ops-guide-action="plugin.gateway-health"
            loading={query.isFetching}
            disabled={!current}
            onClick={() => void query.refetch()}
          >
            {t("slb.refresh")}
          </IqujiButton>
        ) : null}
      </div>
      {current && query.isPending ? (
        <SectionSkeleton label={t("common.loading")} rows={3} columns={4} />
      ) : null}
      {query.error ? (
        <RequestErrorNotice title={t("slb.loadFailed")} message={errorMessage(query.error, t)} />
      ) : null}
      {!current ? (
        <div className="iquji-surface ops-slb-empty-card">
          <IqujiEmptyState title={t("slb.noGateway")} body={t("slb.noGatewayHint")} />
        </div>
      ) : null}
      {current && query.data ? (
        <>
          {query.data.status.lastError ? (
            <RequestErrorNotice title={t("slb.loadFailed")} message={query.data.status.lastError} />
          ) : null}
          {routeEntries.length ? (
            <div className="ops-slb-routes">
              {routeEntries.map((route) => (
                <section key={`${route.applicationId}:${route.id}`} className="ops-slb-route">
                  <header className="ops-slb-route__header">
                    <strong>
                      {route.domains.map((domain) => domain.name).join(" · ") || route.id}{" "}
                      {route.rules.map((rule) => rule.path).join(" · ")}
                    </strong>
                    <code title={t("slb.revision")}>{route.revision.slice(0, 12)}</code>
                  </header>
                  {route.targets.length ? (
                    <IqujiDataTable
                      label={t("slb.targets")}
                      columns={columns}
                      data={route.targets}
                      rowKey={(row) => row.id}
                    />
                  ) : (
                    <div className="iquji-surface ops-slb-route__empty">{t("slb.noTargets")}</div>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="iquji-surface ops-slb-empty-card">
              <IqujiEmptyState title={t("slb.noRoutes")} />
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
