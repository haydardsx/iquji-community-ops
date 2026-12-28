import { IqujiBadge, useIqujiNotification } from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef } from "react";
import type { OperationRun } from "@/contracts/types";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import { isPluginInfrastructureActivity, operationActivityLocation } from "./activity-location";
import { operationActivityChanges } from "./activity-state";
import "./activity.css";

export type OperationScope = {
  section?: "server-runtime" | "application-routes";
  action?: string;
  targetKind?: string;
  targetId?: string;
  projectId?: string;
  applicationId?: string;
  assetApplicationId?: string;
  certificateId?: string;
  domainId?: string;
  serverId?: string;
  tunnelId?: string;
  category?: string;
  navigation?:
    | "projects"
    | "servers"
    | "plugins"
    | "tunnels"
    | "settings"
    | "domains"
    | "secrets"
    | "application-templates";
  pluginId?: string;
  instanceId?: string;
};

export type OperationActivityItem = OperationRun & {
  active: boolean;
  unread: boolean;
  readVersion: string;
  scope: Omit<OperationScope, "serverId"> & { serverIds: string[]; reachable?: boolean };
};
export type OperationActivity = {
  items: OperationActivityItem[];
  activeCount: number;
  unreadCount: number;
};

const EMPTY_ITEMS: OperationActivityItem[] = [];
type ActivityValue = {
  items: OperationActivityItem[];
  revision: number;
  markRead: (id: string, updatedAt: string, status: string) => Promise<void>;
};
const ActivityContext = createContext<ActivityValue>({
  items: EMPTY_ITEMS,
  revision: 0,
  markRead: async () => {},
});
export const OPERATION_ACTIVITY_QUERY_KEY = ["operation-activity"] as const;

export function matchesOperationScope(item: OperationActivityItem, scope: OperationScope) {
  // 服务器入口只通往自有运行操作日志，关联构建由项目部署插件引导。
  if (scope.navigation === "servers" && item.scope.navigation !== "servers") return false;
  if (
    scope.serverId &&
    !scope.pluginId &&
    !scope.navigation &&
    (item.scope.section !== "server-runtime" || item.scope.navigation !== "servers")
  )
    return false;
  return Object.entries(scope).every(([key, value]) => {
    if (!value) return true;
    if (key === "action") return item.action.toLowerCase().includes(value.toLowerCase());
    if (key === "serverId") return item.scope.serverIds.includes(value);
    return item.scope[key as keyof typeof item.scope] === value;
  });
}

/** 点击聚合提醒时沿颜色优先级打开最新的一项，读取后其余未读继续保留。 */
export function selectOperationActivity(
  items: OperationActivityItem[],
  scopes: OperationScope[] = [{}],
  operationId?: string,
) {
  const rank = { danger: 0, info: 1, success: 2 };
  return items
    .filter(
      (item) =>
        operationActivityTone(item) &&
        (!operationId || item.id === operationId) &&
        scopes.some((scope) => matchesOperationScope(item, scope)),
    )
    .sort(
      (left, right) =>
        rank[operationActivityTone(left) ?? "success"] -
          rank[operationActivityTone(right) ?? "success"] ||
        right.updatedAt.localeCompare(left.updatedAt) ||
        left.id.localeCompare(right.id),
    )[0];
}

export function operationActivityTone(item: OperationActivityItem) {
  if (item.scope.reachable === false) return undefined;
  if (item.status === "failed" && item.unread) return "danger" as const;
  if (
    item.active &&
    ["queued", "running"].includes(item.status) &&
    item.queue?.state !== "pending_confirmation"
  )
    return "info" as const;
  if (item.status === "succeeded" && item.unread) return "success" as const;
  return undefined;
}

/** 同一任务只汇总一次；取消、已读及未确认动作不参与父级提示。 */
export function summarizeOperationActivity(
  items: OperationActivityItem[],
  scopes: OperationScope[] = [{}],
  operationId?: string,
) {
  const matching = [
    ...new Map(
      items
        .filter(
          (item) =>
            (!operationId || item.id === operationId) &&
            scopes.some((scope) => matchesOperationScope(item, scope)),
        )
        .map((item) => [item.id, item]),
    ).values(),
  ];
  const tones = matching.map(operationActivityTone);
  const active = tones.filter((tone) => tone === "info").length;
  const failed = tones.filter((tone) => tone === "danger").length;
  const succeeded = tones.filter((tone) => tone === "success").length;
  const tone = failed
    ? ("danger" as const)
    : active
      ? ("info" as const)
      : succeeded
        ? ("success" as const)
        : undefined;
  return {
    active,
    failed,
    succeeded,
    unread: failed + succeeded,
    total: active + failed + succeeded,
    tone,
  };
}

export const SERVER_MONITORING_QUERY_FAMILIES = [
  "monitoring-swarm",
  "monitoring-servers",
  "monitoring-agents",
] as const;

export function operationQueryFamilies(item: OperationActivityItem): string[] {
  const families = ["operation-runs", "operation-run", "operation-logs"];
  const scope = item.scope;
  if (scope.projectId || scope.applicationId)
    families.push(
      "projects",
      "project-workspace",
      "project-applications",
      "deployments",
      "deployment-workspace",
      "application-runtime",
      "application-generations",
      "application-builds",
      "deployment-eligibility",
    );
  if (scope.serverIds.length)
    families.push(
      "servers",
      "server-health",
      "server-resources",
      "server-operation-logs",
      "server-jenkins-access",
      ...SERVER_MONITORING_QUERY_FAMILIES,
      "deployment-eligibility",
    );
  if (scope.tunnelId) families.push("tunnels", "tunnel-detail", "tunnel-runs", "tunnel-probes");
  if (scope.category === "secrets") families.push("secrets");
  if (scope.pluginId || scope.category === "plugins" || scope.category === "application-templates")
    families.push("plugins");
  if (scope.category === "domain-certificates" || scope.category === "domains")
    families.push("domains", "certificates", "certificate-accounts", "resolvers", "ingresses");
  return families;
}

/** 应用仅维护一个持久活动查询，各级导航从同一个快照计算红点。 */
export function OperationActivityProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { t } = useI18n();
  const notification = useIqujiNotification();
  const previous = useRef<OperationActivityItem[] | null>(null);
  const query = useQuery({
    queryKey: OPERATION_ACTIVITY_QUERY_KEY,
    queryFn: () => fetchJson<OperationActivity>("operations/activity"),
    refetchInterval: (query) => (query.state.data?.activeCount ? 2000 : 10000),
    refetchOnWindowFocus: "always",
    staleTime: 1000,
  });
  useOperationError(query.error, t("activity.readFailed"));
  const items = query.data?.items ?? EMPTY_ITEMS;

  useEffect(() => {
    if (!query.data) return;
    if (previous.current) {
      const keys = new Set(
        operationActivityChanges(previous.current, items).flatMap(operationQueryFamilies),
      );
      for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
    }
    previous.current = items;
  }, [items, client, query.data]);

  const markRead = useCallback(
    async (id: string, updatedAt: string, status: string) => {
      if (!["succeeded", "failed", "cancelled"].includes(status)) return;
      try {
        await fetchJson(`operations/runs/${encodeURIComponent(id)}/read`, {
          method: "POST",
          body: { updatedAt, status },
        });
      } catch (error) {
        notification.open({
          title: t("activity.markReadFailed"),
          description: errorMessage(error),
          tone: "danger",
        });
        throw error;
      }
      client.setQueryData<OperationActivity>(OPERATION_ACTIVITY_QUERY_KEY, (current) => {
        if (!current) return current;
        const items = current.items.filter(
          (item) => item.id !== id || item.readVersion !== `${status}:${updatedAt}`,
        );
        return { ...current, items, unreadCount: items.filter((item) => item.unread).length };
      });
      await client.invalidateQueries({ queryKey: OPERATION_ACTIVITY_QUERY_KEY });
    },
    [client, notification, t],
  );

  return (
    <ActivityContext.Provider value={{ items, markRead, revision: query.dataUpdatedAt }}>
      {children}
    </ActivityContext.Provider>
  );
}

export const useOperationActivity = () => useContext(ActivityContext);

export function OperationActivityDot({
  scope = {},
  scopes,
  operationId,
  interactive = false,
  infrastructure = false,
}: {
  scope?: OperationScope;
  scopes?: OperationScope[];
  operationId?: string;
  interactive?: boolean;
  infrastructure?: boolean;
}) {
  const { items } = useOperationActivity();
  const router = useRouter({ warn: false });
  const { t } = useI18n();
  const eligible = infrastructure ? items.filter(isPluginInfrastructureActivity) : items;
  const summary = summarizeOperationActivity(eligible, scopes ?? [scope], operationId);
  if (!summary.tone) return null;
  const label = [
    summary.failed ? t("activity.failedUnread", { count: summary.failed }) : "",
    summary.active ? t("activity.inProgress", { count: summary.active }) : "",
    summary.succeeded ? t("activity.succeededUnread", { count: summary.succeeded }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const badge = <IqujiBadge variant="dot" tone={summary.tone} aria-label={label} title={label} />;
  const target = selectOperationActivity(eligible, scopes ?? [scope], operationId);
  if (!interactive || !router || !target) return badge;
  const location = operationActivityLocation(target);
  const open = () => void router.navigate(location);
  return (
    <a
      href={`${location.to}?${new URLSearchParams(location.search)}`}
      className="ops-activity-link"
      aria-label={`${label} · ${t("operations.viewLogs")}`}
      title={`${label} · ${t("operations.viewLogs")}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        open();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          open();
        }
      }}
    >
      {badge}
    </a>
  );
}
