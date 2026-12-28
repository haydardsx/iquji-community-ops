import { IqujiBadge, IqujiButton, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { probeServerRuntime } from "./api";
import { SharedEnvironmentResourceDetail } from "./SharedEnvironmentResourceDetail";
import { fetchSharedEnvironment, sharedEnvironmentKey } from "./shared-environment-api";
import {
  type EnvironmentCapability,
  environmentName,
  environmentSource,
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

/** 概览按资源分卡展示，详情和维护使用独立对话框。 */
export function SharedEnvironmentPanel({
  serverId,
  heading,
  initialResource,
  suspended = false,
  onBusyChange,
}: {
  serverId: string;
  heading?: ReactNode;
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

  if (query.isPending)
    return (
      <div className="ops-shared-environment">
        {heading}
        <IqujiLoadingState label={t("common.loading")} />
      </div>
    );

  return (
    <div
      className="ops-shared-environment"
      data-ops-guide-action="server.shared-environment"
      data-ops-guide-server={serverId}
    >
      <div className="ops-environment-toolbar">
        {heading}
        {query.data?.checkedAt ? (
          <time className="ops-shared-environment__meta" dateTime={query.data.checkedAt}>
            {t("sharedEnvironment.checkedAt", {
              time: new Date(query.data.checkedAt).toLocaleString(locale),
            })}
          </time>
        ) : null}
        <div className="ops-environment-toolbar__actions">
          <OperationHistoryButton
            scope={{ serverId, navigation: "servers", section: "server-runtime" }}
          />
          <IqujiButton
            compact
            variant="secondary"
            disabled={busy}
            loading={probing}
            iconStart={<IqujiIcon decorative name="refresh" size={14} />}
            onClick={() => void refresh()}
          >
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
          const cluster = resource.scope === "cluster";
          const presentation = environmentStatus(resource.status, cluster, t);
          const name = environmentName(resource, t);
          const source = environmentSource(resource, t);
          const count = environmentUsers(resource.users, t).length;
          const usage = count
            ? t("environmentOverview.uses", { count })
            : t("environmentOverview.noUses");
          const version = resource.status !== "missing" && resource.version;
          const role =
            resource.status !== "missing" &&
            (resource.role === "manager" || resource.role === "worker")
              ? t(`sharedEnvironment.${resource.role}`)
              : "";
          const value = [version, role].filter(Boolean).join(" · ");
          return (
            <IqujiButton
              key={resource.id}
              variant="ghost"
              className="ops-server-fact ops-environment-resource"
              allowLabelWrap
              disabled={busy}
              aria-label={[
                name,
                presentation.label,
                value,
                usage,
                source,
                t("environmentOverview.details"),
              ]
                .filter(Boolean)
                .join(" · ")}
              onClick={() => setSelected(resource.capability)}
            >
              <span className="ops-server-fact__head">
                <span className="ops-server-fact__label">
                  <IqujiIcon
                    decorative
                    name={cluster ? "network" : "boxes"}
                    size={15}
                    strokeWidth={1.6}
                  />
                  {name}
                </span>
                <IqujiBadge className="ops-server-pill" tone={presentation.tone}>
                  {presentation.label}
                </IqujiBadge>
              </span>
              <span className="ops-server-fact__body">
                <span className="ops-environment-resource__value">
                  <strong data-mono={version ? true : undefined}>{value || usage}</strong>
                  {value ? <span>{usage}</span> : null}
                </span>
                <span className="ops-environment-resource__source">
                  {source}
                  <IqujiIcon decorative name="chevron-right" size={14} />
                </span>
              </span>
            </IqujiButton>
          );
        })}
      </div>
      {current ? (
        <SharedEnvironmentResourceDetail
          key={`${serverId}:${current.id}`}
          serverId={serverId}
          resource={current}
          checkedAt={query.data?.checkedAt}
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
