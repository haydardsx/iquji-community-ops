import { IqujiButton, IqujiDialog } from "@iquji-community/web-component";
import { useCallback, useEffect, useState } from "react";
import type { SharedEnvironmentResource } from "@/contracts/shared-environment";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { EnvironmentMirrors, EnvironmentMirrorsEditor } from "./EnvironmentMirrors";
import { SharedEnvironmentMaintenance } from "./SharedEnvironmentMaintenance";
import {
  environmentName,
  environmentSource,
  environmentStatus,
  environmentUsers,
} from "./shared-environment-presentation";

import "./environment-detail.css";

function formatId(value: string) {
  return value.length > 25 ? `${value.slice(0, 18)}…${value.slice(-6)}` : value;
}

function detailTime(value: string | undefined, locale: string, format: "date" | "minute") {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.valueOf())) return null;
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString(locale)}>
      {format === "date"
        ? date.toLocaleDateString(locale)
        : date.toLocaleString(locale, {
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
    </time>
  );
}

function EnvironmentMeta({
  resource,
  checkedAt,
}: {
  resource: SharedEnvironmentResource;
  checkedAt?: string;
}) {
  const { t, locale } = useI18n();
  const source = resource.installationSource;
  const installed = detailTime(source?.installedAt, locale, "date");
  const checked = detailTime(checkedAt, locale, "minute");
  const existing =
    !source &&
    resource.scope === "server" &&
    resource.ownership === "observed" &&
    resource.status === "ready";
  const origin = environmentSource(resource, t);
  const label = existing
    ? `${t("environmentOverview.existingRuntime")} · ${origin}`
    : installed && source?.kind === "plugin" && source.pluginName
      ? t("environmentOverview.pluginInstalledAt", { name: source.pluginName })
      : origin;
  return (
    <span className="ops-environment-detail__meta">
      {resource.status !== "missing" && (
        <span>
          <span title={existing ? label : origin}>{label}</span>
          {installed}
        </span>
      )}
      <span>
        {checked ? t("environmentOverview.probedAt") : t("environmentOverview.probeUnknown")}
        {checked}
      </span>
    </span>
  );
}

function EnvironmentCopy({
  value,
  label,
  all = false,
}: {
  value: string;
  label: string;
  all?: boolean;
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<"copied" | "copyFailed">();
  useEffect(() => {
    if (!result) return;
    const timeout = window.setTimeout(() => setResult(undefined), 1500);
    return () => window.clearTimeout(timeout);
  }, [result]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setResult("copied");
    } catch {
      setResult("copyFailed");
    }
  };
  return (
    <IqujiButton
      variant={all ? "secondary" : "ghost"}
      compact
      data-result={result}
      aria-label={result ? t(`common.${result}`) : t("common.copyTarget", { target: label })}
      iconStart={
        all ? undefined : (
          <OpsIcon
            decorative
            name={result === "copied" ? "check" : "copy"}
            size={13}
            strokeWidth={1.7}
          />
        )
      }
      onClick={() => void copy()}
    >
      <span aria-live="polite">
        {result
          ? t(`common.${result}`)
          : all
            ? t("environmentOverview.copyTechnical")
            : t("common.copy")}
      </span>
    </IqujiButton>
  );
}

/** 下载源独立编辑，集群成员与使用者按实际资源展示。 */
export function SharedEnvironmentResourceDetail({
  serverId,
  resource,
  checkedAt,
  open,
  suspended = false,
  onClose,
  onBusyChange,
}: {
  serverId: string;
  resource: SharedEnvironmentResource;
  checkedAt?: string;
  open: boolean;
  suspended?: boolean;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [mirrorEditing, setMirrorEditing] = useState(false);
  const changeBusy = useCallback(
    (value: boolean) => {
      setBusy(value);
      onBusyChange?.(value);
    },
    [onBusyChange],
  );
  const changeMirrorEditing = (value: boolean) => {
    setMirrorEditing(value);
    onBusyChange?.(value);
  };
  const presentation = environmentStatus(resource.status, resource.scope === "cluster", t);
  const users = environmentUsers(resource.users, t);
  const installed = resource.status !== "missing";
  const visibleMembers = installed ? resource.members : [];
  const isCluster = resource.scope === "cluster";
  const metrics: { label: string; value: string; mono?: boolean }[] = [];
  if (installed) {
    metrics.push({
      label: t("environmentOverview.ownership"),
      value: t(
        resource.ownership === "managed"
          ? "environmentOverview.managed"
          : "environmentOverview.observed",
      ),
    });
    if (isCluster && (resource.role === "manager" || resource.role === "worker")) {
      metrics.push({
        label: t("environmentOverview.role"),
        value: t(`sharedEnvironment.${resource.role}`),
      });
    }
    if (resource.version) {
      metrics.push({
        label: t(isCluster ? "sharedEnvironment.version" : "environmentOverview.dockerVersion"),
        value: resource.version,
        mono: true,
      });
    }
  }
  const references = [...new Set(resource.users.map((user) => user.resourceId).filter(Boolean))];
  const facts = [{ label: t("environmentOverview.resource"), values: [resource.id] }];
  if (isCluster && installed && resource.clusterId) {
    facts.push({ label: t("environmentOverview.clusterId"), values: [resource.clusterId] });
  }
  if (references.length) facts.push({ label: t("environmentOverview.refs"), values: references });
  const [identifier, ...referenceRows] = facts.flatMap(({ label, values }) =>
    values.map((value) => ({ label, value })),
  );
  const technical = [identifier, ...metrics, ...referenceRows]
    .map(({ label, value }) => `${label}: ${value}`)
    .join("\n");
  return (
    <>
      <IqujiDialog
        className="ops-environment-dialog"
        // 维护表单仍使用嵌套弹窗，下载源编辑器则独立挂载在详情弹窗之外。
        open={open && !suspended && !mirrorEditing}
        onOpenChange={(next) => {
          if (!next && !busy) onClose();
        }}
        title={
          <span className="ops-environment-detail__title">
            <span className="ops-environment-detail__icon">
              <OpsIcon
                decorative
                name={isCluster ? "network" : "container"}
                size={20}
                strokeWidth={1.6}
              />
            </span>
            <span className="ops-environment-detail__heading">
              <span>{environmentName(resource, t)}</span>
              <EnvironmentMeta resource={resource} checkedAt={checkedAt} />
            </span>
          </span>
        }
        headerActions={
          <span className="ops-environment-status" data-tone={presentation.tone}>
            {presentation.label}
          </span>
        }
        closeLabel={t("common.close")}
        size="md"
        layout="compact"
        width="min(92vw, 640px)"
        actions={
          <div className="ops-dialog-actions ops-environment-actions">
            <span className="ops-environment-actions__hint">
              {t("environmentOverview.probeHint")}
              {!busy && (
                <span>
                  <kbd>Esc</kbd> {t("common.close")}
                </span>
              )}
            </span>
            <EnvironmentCopy all value={technical} label={t("environmentOverview.technical")} />
            <SharedEnvironmentMaintenance
              serverId={serverId}
              capability={resource.capability}
              resource={resource}
              suspended={suspended}
              onBusyChange={changeBusy}
            />
            <IqujiButton
              compact
              variant={installed ? "primary" : "secondary"}
              disabled={busy}
              onClick={onClose}
            >
              {t("common.close")}
            </IqujiButton>
          </div>
        }
      >
        <section className="ops-environment-detail">
          {resource.capability === "container.runtime" && (
            <EnvironmentMirrors
              key={serverId}
              serverId={serverId}
              onEdit={() => changeMirrorEditing(true)}
            />
          )}
          <section className="ops-environment-block">
            <h3>
              {t("environmentOverview.users")} <span>{users.length}</span>
            </h3>
            {users.length ? (
              <ul className="ops-environment-detail__items">
                {users.map((user) => (
                  <li key={user.id}>
                    <OpsIcon
                      decorative
                      name={
                        user.kind === "plugin"
                          ? "boxes"
                          : user.kind === "application"
                            ? "container"
                            : "network"
                      }
                      size={14}
                      strokeWidth={1.7}
                    />
                    <span>{user.label}</span>
                    <small>
                      {t(
                        `sharedEnvironment.kind${user.kind[0].toUpperCase()}${user.kind.slice(1)}`,
                      )}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ops-muted">{t("environmentOverview.noUses")}</p>
            )}
          </section>
          {isCluster && visibleMembers.length > 0 && (
            <section className="ops-environment-block">
              <h3>
                {t("environmentOverview.members")} <span>{visibleMembers.length}</span>
              </h3>
              <ul className="ops-environment-detail__items">
                {visibleMembers.map((member) => (
                  <li key={member.serverId}>
                    <OpsIcon decorative name="server" size={14} strokeWidth={1.7} />
                    <span>{member.name}</span>
                    <small>
                      {member.role === "manager" || member.role === "worker"
                        ? t(`sharedEnvironment.${member.role}`)
                        : t("common.unknown")}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="ops-environment-block">
            <h3>{t("environmentOverview.technical")}</h3>
            {metrics.length > 0 && (
              <dl className="ops-environment-metrics" data-tone={presentation.tone}>
                {metrics.map(({ label, value, mono }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{mono ? <code>{value}</code> : value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <dl className="ops-environment-detail__facts">
              {facts.map(({ label, values }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  {values.map((value, index) => (
                    <dd key={value}>
                      <code title={value}>{formatId(value)}</code>
                      <EnvironmentCopy
                        label={values.length > 1 ? `${label} ${index + 1}` : label}
                        value={value}
                      />
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
          </section>
        </section>
      </IqujiDialog>
      {mirrorEditing ? (
        <EnvironmentMirrorsEditor
          serverId={serverId}
          open={open}
          suspended={suspended}
          onClose={() => changeMirrorEditing(false)}
        />
      ) : null}
    </>
  );
}
