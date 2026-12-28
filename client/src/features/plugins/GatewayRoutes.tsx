import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { GatewayRouteConfig, GatewayRouteInput } from "@/contracts/gateway";
import type { Server } from "@/contracts/types";
import { fetchDomains } from "@/features/domains/api";
import { fetchProjectApplications, fetchProjects } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";

import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { type GatewayApplicationOption, GatewayRouteDialog } from "./GatewayRouteDialog";
import { entryChoice, trafficShare } from "./gateway-route-draft";
import {
  createGatewayRoute,
  deleteGatewayRoute,
  fetchGatewayRoutes,
  publishGatewayRoute,
  updateGatewayRoute,
} from "./gateway-routes-api";
import type { GatewayPrefill } from "./TinySLBWorkspace";

type EditorState = {
  route?: GatewayRouteConfig;
  prefill?: GatewayPrefill;
  entries?: GatewayRouteConfig[];
  chooseRequired?: boolean;
};

/** 网关独立维护入口草稿，保存配置与发布转发规则是两个分开的操作。 */
export function GatewayRoutes({ server, prefill }: { server: Server; prefill?: GatewayPrefill }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();

  const notice = useOperationNotice();
  const operation = useConfirmedOperation();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [publishTarget, setPublishTarget] = useState<GatewayRouteConfig | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GatewayRouteConfig | null>(null);
  const consumedPrefill = useRef<string | undefined>(undefined);
  const routes = useQuery({
    queryKey: ["gateway-routes", server.id],
    queryFn: () => fetchGatewayRoutes(server.id),
    refetchInterval: 10000,
  });
  const domainsQuery = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const projects = useQuery({ queryKey: ["projects"], queryFn: fetchProjects });
  const appPages = useQueries({
    queries: (projects.data?.items ?? []).map((project) => ({
      queryKey: ["project-applications", project.id],
      queryFn: () => fetchProjectApplications(project.id),
    })),
  });
  const applications = appPages.flatMap((page) => page.data?.items ?? []);
  const applicationById = new Map(applications.map((app) => [app.id, app]));
  const projectNames = new Map(projects.data?.items.map((project) => [project.id, project.name]));
  const appOptions: GatewayApplicationOption[] = Array.from(
    new Map(
      [
        ...applications,
        ...(routes.data?.items ?? []).map((route) => ({
          id: route.applicationId,
          name: route.applicationName,
        })),
      ].map((item) => [item.id, { id: item.id, name: item.name }]),
    ).values(),
  );
  const availableDomains = (domainsQuery.data?.items ?? []).filter((domain) =>
    domain.serverIds?.includes(server.id),
  );
  const domainsById = new Map(
    (domainsQuery.data?.items ?? []).map((domain) => [domain.id, domain]),
  );

  useEffect(() => {
    if (!prefill) {
      consumedPrefill.current = undefined;
      return;
    }
    if (
      consumedPrefill.current === JSON.stringify(prefill) ||
      !routes.isSuccess ||
      !domainsQuery.isSuccess ||
      !availableDomains.length
    )
      return;
    if (projects.isPending || appPages.some((page) => page.isPending)) return;
    consumedPrefill.current = JSON.stringify(prefill);
    const { entries, route } = entryChoice(routes.data.items, prefill);
    setEditor({ prefill, entries, route, chooseRequired: entries.length > 0 && !route });
    void navigate({
      to: "/plugins",
      search: (previous: Record<string, unknown>) => ({ ...previous, gatewayPrefill: undefined }),
      replace: true,
    });
  }, [
    prefill,
    projects.isPending,
    appPages,
    navigate,
    routes.isSuccess,
    routes.data,
    domainsQuery.isSuccess,
    availableDomains.length,
  ]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["gateway-routes", server.id] });
    void client.invalidateQueries({ queryKey: ["plugins", "gateway", server.id] });
  };
  const save = useMutation({
    mutationFn: ({ route, input }: { route?: GatewayRouteConfig; input: GatewayRouteInput }) =>
      route ? updateGatewayRoute(server.id, route.id, input) : createGatewayRoute(server.id, input),
    onSuccess: () => {
      setEditor(null);
      notice(t("gatewayWorkspace.draftSaved"));
      refresh();
    },
  });
  useOperationError(save.error, t("gatewayWorkspace.saveFailed"));

  const submit = async (target: GatewayRouteConfig | null, remove: boolean) => {
    if (!target) return;
    try {
      await operation.submit({
        action: remove ? "delete_gateway_route" : "apply_gateway_route",
        targetKind: "gateway_route",
        targetId: target.id,
        label: t(remove ? "gatewayWorkspace.removeRouteTitle" : "gatewayWorkspace.publishRoute"),
        create: (requestKey) =>
          (remove ? deleteGatewayRoute : publishGatewayRoute)(server.id, target.id, requestKey),
      });
      setPublishTarget(null);
      setDeleteTarget(null);
      refresh();
    } catch {
      // 操作会话显示错误，保留确认窗口供用户重试。
    }
  };
  const statusLabel = (status: GatewayRouteConfig["status"]) =>
    t(`gatewayWorkspace.status.${status}`);
  const statusTone = (status: GatewayRouteConfig["status"]) =>
    status === "active" ? "success" : status === "failed" ? "danger" : "neutral";

  return (
    <section
      className="ops-gateway-routes"
      aria-label={t("gatewayWorkspace.routesTitle")}
      data-ops-guide-section="gateway-routes"
      data-ops-guide-gateway={server.id}
    >
      <header className="ops-gateway-routes__header">
        <div>
          <h2>{t("gatewayWorkspace.routesTitle")}</h2>
          <p>{t("gatewayWorkspace.routesDescription")}</p>
        </div>
        <IqujiButton
          compact
          iconStart={<OpsIcon decorative name="plus" size={15} />}
          disabled={
            !projects.isSuccess ||
            !availableDomains.length ||
            appPages.some((page) => page.isPending)
          }
          onClick={() => setEditor({})}
          data-ops-guide-action="gateway.route.create"
        >
          {t("gatewayWorkspace.addRoute")}
        </IqujiButton>
      </header>
      {routes.error || domainsQuery.error || projects.error ? (
        <RequestErrorNotice
          title={t("slb.loadFailed")}
          message={errorMessage(routes.error ?? domainsQuery.error ?? projects.error, t)}
        />
      ) : null}
      {routes.isPending || domainsQuery.isPending || projects.isPending ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : null}
      {!routes.isPending && routes.data?.items.length ? (
        <div className="ops-gateway-routes__list">
          {routes.data.items.map((route) => {
            const app = applicationById.get(route.applicationId);
            const subtitle = app?.description?.trim() || (app && projectNames.get(app.projectId));
            const rootPath = route.rules.some((rule) => rule.path === "/");
            const busy = save.isPending || route.status === "pending" || operation.isPending;
            const canPublish =
              route.domainIds.length > 0 &&
              route.domainIds.every((id) => availableDomains.some((item) => item.id === id));
            return (
              <article
                className="ops-gateway-route-card"
                data-ops-guide-route={route.id}
                key={route.id}
              >
                <header className="ops-gateway-route-card__header">
                  <div className="ops-gateway-route-card__identity">
                    <span className="ops-gateway-route-card__icon" data-root={rootPath}>
                      <OpsIcon
                        decorative
                        name={rootPath ? "monitor" : "code"}
                        size={15}
                        strokeWidth={1.8}
                      />
                    </span>
                    <div>
                      <h3>{app?.name || route.applicationName}</h3>
                      {subtitle ? <p title={subtitle}>{subtitle}</p> : null}
                    </div>
                  </div>
                  <div className="ops-gateway-route-card__actions">
                    <OperationHistoryButton
                      iconOnly
                      scope={{
                        serverId: server.id,
                        assetApplicationId: route.applicationId,
                        targetKind: "gateway_route",
                        targetId: route.id,
                        section: "application-routes",
                      }}
                    />
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      label={t("gatewayWorkspace.editRoute")}
                      icon={<OpsIcon decorative name="pencil" size={14} strokeWidth={1.75} />}
                      disabled={busy}
                      data-ops-guide-action="gateway.route.edit"
                      onClick={() => setEditor({ route })}
                    />
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      label={t("gatewayWorkspace.publishRoute")}
                      icon={<OpsIcon decorative name="arrow-up" size={14} strokeWidth={1.75} />}
                      disabled={busy || !canPublish}
                      onClick={() => {
                        operation.reset();
                        setPublishTarget(route);
                      }}
                      data-ops-guide-action="gateway.route.publish"
                    />
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      data-ops-guide-action="gateway.route.delete"
                      label={t("gatewayWorkspace.removeRouteTitle")}
                      icon={<OpsIcon decorative name="trash" size={14} strokeWidth={1.75} />}
                      disabled={busy}
                      onClick={() => {
                        operation.reset();
                        setDeleteTarget(route);
                      }}
                    />
                  </div>
                </header>
                <div className="ops-gateway-route-card__body">
                  <div className="ops-gateway-route-card__title">
                    <strong>{route.name || route.applicationName}</strong>
                    <IqujiBadge tone={statusTone(route.status)}>
                      {statusLabel(route.status)}
                    </IqujiBadge>
                  </div>
                  <div className="ops-gateway-route-card__map">
                    <span title={t("gatewayWorkspace.domains")}>
                      {route.domainIds.map((id) => domainsById.get(id)?.name ?? id).join(" · ") ||
                        "—"}
                    </span>
                    <code title={t("gatewayWorkspace.path")}>
                      {route.rules.map((rule) => rule.path).join(" · ") || "—"}
                    </code>
                    <div
                      className="ops-gateway-route-card__targets"
                      title={t("gatewayWorkspace.targets")}
                    >
                      <OpsIcon decorative name="arrow-right" size={13} />
                      <div>
                        {route.upstreams.map((target) => (
                          <span key={target.id} title={target.name || undefined}>
                            {route.upstreams.length > 1 && target.name ? `${target.name} · ` : null}
                            {target.protocol}://
                            {target.address.includes(":") ? `[${target.address}]` : target.address}:
                            {target.port} {trafficShare(target, route.upstreams)}
                          </span>
                        ))}
                        {!route.upstreams.length ? t("slb.noTargets") : null}
                      </div>
                    </div>
                  </div>
                  {route.lastError ? (
                    <p className="ops-gateway-route-card__error">{route.lastError}</p>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      {!routes.isPending && routes.data && !routes.data.items.length ? (
        <p className="ops-muted">
          {t(
            availableDomains.length
              ? "gatewayWorkspace.noRoutesHint"
              : "gatewayWorkspace.noBoundDomains",
          )}
        </p>
      ) : null}
      {editor ? (
        <GatewayRouteDialog
          key={editor.chooseRequired ? "choose" : (editor.route?.id ?? "new")}
          entries={editor.entries ?? []}
          chooseRequired={Boolean(editor.chooseRequired)}
          onChoose={(route) => setEditor({ ...editor, route, chooseRequired: false })}
          route={editor.route}
          prefill={editor.prefill}
          applications={appOptions}
          domains={availableDomains}
          busy={save.isPending}
          onClose={() => setEditor(null)}
          onSave={(input) => save.mutate({ route: editor.route, input })}
        />
      ) : null}
      <IqujiConfirmDialog
        open={Boolean(publishTarget)}
        title={t("gatewayWorkspace.publishConfirmTitle")}
        confirmLabel={t("gatewayWorkspace.publishRoute")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmDisabled={operation.isPending}
        onOpenChange={(open) => {
          if (!open && !operation.isPending) setPublishTarget(null);
        }}
        onConfirm={() => void submit(publishTarget, false)}
      >
        {t("gatewayWorkspace.publishConfirmBody", {
          route: publishTarget?.name ?? "",
          server: server.name,
        })}
      </IqujiConfirmDialog>
      <IqujiConfirmDialog
        open={Boolean(deleteTarget)}
        title={t("gatewayWorkspace.removeRouteTitle")}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmDisabled={operation.isPending}
        onOpenChange={(open) => {
          if (!open && !operation.isPending) setDeleteTarget(null);
        }}
        onConfirm={() => {
          void submit(deleteTarget, true);
        }}
      >
        {t("gatewayWorkspace.removeRouteBody", { route: deleteTarget?.name ?? "" })}
      </IqujiConfirmDialog>
    </section>
  );
}
