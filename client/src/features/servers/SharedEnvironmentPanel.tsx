import { IqujiBadge, IqujiButton, IqujiLoadingState } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { probeServerRuntime } from "./api";
import { SharedEnvironmentResourceDetail } from "./SharedEnvironmentResourceDetail";
import { fetchSharedEnvironment, sharedEnvironmentKey } from "./shared-environment-api";
import {
  type EnvironmentCapability,
  environmentName,
  environmentStatus,
  environmentUsers,
} from "./shared-environment-presentation";
import "./shared-environment.css";

export function useSharedEnvironment(serverId: string) {
  return useQuery({
    queryKey: sharedEnvironmentKey(serverId),
    queryFn: () => fetchSharedEnvironment(serverId),
    enabled: Boolean(serverId),
    refetchInterval: 15000,
  });
}

/** 环境概览始终保持资源列表，详情和维护使用独立对话框。 */
export function SharedEnvironmentPanel({
  serverId,
  initialResource,
  suspended = false,
  onBusyChange,
}: {
  serverId: string;
  initialResource?: EnvironmentCapability;
  suspended?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const query = useSharedEnvironment(serverId);
  const [selected, setSelected] = useState<EnvironmentCapability | undefined>(initialResource);
  const [probing, setProbing] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const changeBusy = useCallback(
    (next: boolean) => {
      setBusy(next);
      onBusyChange?.(next);
    },
    [onBusyChange],
  );
  useEffect(() => {
    setSelected(serverId ? initialResource : undefined);
    setFailure(undefined);
  }, [serverId, initialResource]);
  const current = query.data?.resources.find((item) => item.capability === selected);
  const refresh = async () => {
    setProbing(true);
    setFailure(undefined);
    try {
      await probeServerRuntime(serverId);
      await Promise.all(
        ["shared-environment", "server-health", "servers", "plugins", "monitoring-swarm"].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    } catch (error) {
      setFailure(error);
    } finally {
      setProbing(false);
    }
  };

  if (query.isPending) return <IqujiLoadingState label={t("common.loading")} />;

  return (
    <div className="ops-shared-environment">
      <div className="ops-environment-toolbar">
        <span className="ops-shared-environment__meta">
          {query.data?.checkedAt
            ? t("sharedEnvironment.checkedAt", {
                time: new Date(query.data.checkedAt).toLocaleString(locale),
              })
            : null}
        </span>
        <div className="ops-environment-toolbar__actions">
          <OperationHistoryButton
            scope={{ serverId, navigation: "servers", section: "server-runtime" }}
          />
          <IqujiButton
            compact
            variant="secondary"
            disabled={busy}
            loading={probing}
            onClick={() => void refresh()}
          >
            <IqujiIcon decorative name="refresh" size={14} />
            {t("environmentOverview.refresh")}
          </IqujiButton>
        </div>
      </div>
      {query.error || failure ? (
        <RequestErrorNotice
          title={t(failure ? "environmentOverview.inspectFailed" : "sharedEnvironment.loadFailed")}
          message={errorMessage(failure ?? query.error, t)}
        />
      ) : null}
      <div className="ops-environment-list">
        {query.data?.resources.map((resource) => {
          const presentation = environmentStatus(resource.status, resource.scope === "cluster", t);
          const users = environmentUsers(resource.users, t);
          return (
            <IqujiButton
              key={resource.id}
              variant="ghost"
              className="ops-environment-resource"
              disabled={busy}
              aria-label={`${environmentName(resource, t)} · ${presentation.label} · ${t("environmentOverview.details")}`}
              onClick={() => setSelected(resource.capability)}
            >
              <IqujiIcon
                decorative
                name={resource.scope === "cluster" ? "network" : "boxes"}
                size={20}
              />
              <span className="ops-environment-resource__copy">
                <strong>{environmentName(resource, t)}</strong>
                <span>
                  {[
                    resource.status !== "missing" && resource.version ? resource.version : "",
                    resource.status !== "missing" &&
                    (resource.role === "manager" || resource.role === "worker")
                      ? t(`sharedEnvironment.${resource.role}`)
                      : "",
                    users.length ? t("environmentOverview.uses", { count: users.length }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || t("environmentOverview.noUses")}
                </span>
              </span>
              <IqujiBadge tone={presentation.tone}>{presentation.label}</IqujiBadge>
              <IqujiIcon decorative name="chevron-right" size={16} />
            </IqujiButton>
          );
        })}
      </div>
      {current ? (
        <SharedEnvironmentResourceDetail
          key={`${serverId}:${current.id}`}
          serverId={serverId}
          resource={current}
          open
          suspended={suspended}
          onClose={() => {
            if (!busy) setSelected(undefined);
          }}
          onBusyChange={changeBusy}
        />
      ) : null}
    </div>
  );
}
