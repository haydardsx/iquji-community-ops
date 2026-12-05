import { IqujiBadge, IqujiButton, IqujiDialog } from "@iquji-community/web-component";
import { useCallback, useState } from "react";
import type { SharedEnvironmentResource } from "@/contracts/shared-environment";
import { useI18n } from "@/shared/i18n";
import { SharedEnvironmentMaintenance } from "./SharedEnvironmentMaintenance";
import {
  environmentName,
  environmentStatus,
  environmentUsers,
} from "./shared-environment-presentation";

/** 资源详情只负责一个环境；使用者、成员及标识默认收起。 */
export function SharedEnvironmentResourceDetail({
  serverId,
  resource,
  open,
  suspended = false,
  onClose,
  onBusyChange,
}: {
  serverId: string;
  resource: SharedEnvironmentResource;
  open: boolean;
  suspended?: boolean;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const changeBusy = useCallback(
    (value: boolean) => {
      setBusy(value);
      onBusyChange?.(value);
    },
    [onBusyChange],
  );
  const presentation = environmentStatus(resource.status, resource.scope === "cluster", t);
  const users = environmentUsers(resource.users, t);
  const visibleMembers = resource.status === "missing" ? [] : resource.members;
  return (
    <IqujiDialog
      open={open && !suspended && !busy}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={environmentName(resource, t)}
      closeLabel={t("common.close")}
      size="md"
      layout="compact"
      width="min(92vw, 640px)"
      actions={
        <div className="ops-dialog-actions">
          <IqujiButton
            variant="secondary"
            style={{ width: "auto", flex: "0 0 auto" }}
            onClick={onClose}
          >
            {t("common.close")}
          </IqujiButton>
        </div>
      }
    >
      <section className="ops-environment-detail">
        <header className="ops-environment-detail__header">
          <div>
            <span className="ops-shared-environment__meta">
              {resource.status !== "missing" && resource.version ? `${resource.version} · ` : ""}
              {resource.status !== "missing"
                ? t(
                    resource.ownership === "managed"
                      ? "environmentOverview.managed"
                      : "environmentOverview.observed",
                  )
                : t("environmentOverview.notConfigured")}
            </span>
          </div>
          <IqujiBadge tone={presentation.tone}>{presentation.label}</IqujiBadge>
        </header>
        <SharedEnvironmentMaintenance
          serverId={serverId}
          capability={resource.capability}
          suspended={suspended}
          onBusyChange={changeBusy}
        />
        <div className="ops-environment-detail__sections">
          <details className="ops-environment-disclosure">
            <summary>
              <span>{t("environmentOverview.users")}</span>
              <span>{users.length}</span>
            </summary>
            {users.length ? (
              <ul className="ops-environment-detail__items">
                {users.map((user) => (
                  <li key={user.id}>
                    <span>{user.label}</span>
                    <span>
                      {t(
                        `sharedEnvironment.kind${user.kind[0].toUpperCase()}${user.kind.slice(1)}`,
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ops-muted">{t("environmentOverview.noUses")}</p>
            )}
          </details>
          {resource.scope === "cluster" && visibleMembers.length ? (
            <details className="ops-environment-disclosure">
              <summary>
                <span>{t("environmentOverview.members")}</span>
                <span>{visibleMembers.length}</span>
              </summary>
              <ul className="ops-environment-detail__items">
                {visibleMembers.map((member) => (
                  <li key={member.serverId}>
                    <span>{member.name}</span>
                    <span>
                      {member.role === "manager" || member.role === "worker"
                        ? t(`sharedEnvironment.${member.role}`)
                        : t("common.unknown")}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <details className="ops-environment-disclosure">
            <summary>{t("environmentOverview.technical")}</summary>
            <dl className="ops-environment-detail__facts">
              <div>
                <dt>{t("environmentOverview.resource")}</dt>
                <dd>
                  <code>{resource.id}</code>
                </dd>
              </div>
              {resource.clusterId && resource.status !== "missing" ? (
                <div>
                  <dt>{t("environmentOverview.clusterId")}</dt>
                  <dd>
                    <code>{resource.clusterId}</code>
                  </dd>
                </div>
              ) : null}
              {resource.users.length ? (
                <div>
                  <dt>{t("environmentOverview.refs")}</dt>
                  <dd>
                    {[...new Set(resource.users.map((user) => user.resourceId))].map((id) => (
                      <code key={id}>{id}</code>
                    ))}
                  </dd>
                </div>
              ) : null}
            </dl>
          </details>
        </div>
      </section>
    </IqujiDialog>
  );
}
