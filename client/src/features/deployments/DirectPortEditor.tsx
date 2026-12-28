import { IqujiButton, IqujiInput } from "@iquji-community/web-component";
import { useMutation, useQuery } from "@tanstack/react-query";
import "./published-ports.css";
import { useEffect, useRef, useState } from "react";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { fetchApplicationRuntime } from "@/features/projects/api";
import { ApiError, errorMessage, fetchJson } from "@/shared/api/client";
import { useAutomationForm, useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { CopyButton } from "@/shared/ui/copy-button";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";

type PortRow = { key: string; label: string; portName: string; value: string };
function rowsFor(config: ApplicationDeploymentConfig): PortRow[] {
  const runtime = config.containerConfig;
  if (runtime?.ports?.length)
    return runtime.ports.map((port) => ({
      key: `port:${port.name}`,
      label: `${port.name} · ${port.targetPort}/${port.protocol.toUpperCase()}`,
      portName: port.name,
      value: String(port.publishedPort || ""),
    }));
  return [];
}

export function DirectPortEditor({
  applicationId,
  disabled,
  config,
  onSaved,
  onDraftChange,
}: {
  applicationId: string;
  disabled: boolean;
  config: ApplicationDeploymentConfig;
  onSaved: () => void;
  onDraftChange: (dirty: boolean) => void;
}) {
  const { t } = useI18n();

  const notice = useOperationNotice();
  const [open, setOpen] = useState(false);
  const [baseline, setBaseline] = useState(config);
  const incoming = useRef(config);
  const [rows, setRows] = useState(() => rowsFor(config));
  const dirty = JSON.stringify(rows) !== JSON.stringify(rowsFor(baseline));
  const validPorts = rows.every(({ value }) => {
    const port = value.trim();
    return !port || (/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535);
  });
  const reset = () => {
    setBaseline(config);
    setRows(rowsFor(config));
  };
  useEffect(() => {
    if (incoming.current === config) return;
    incoming.current = config;
    if (!dirty) {
      setBaseline(config);
      setRows(rowsFor(config));
    }
  }, [config, dirty]);
  const runtime = useQuery({
    queryKey: ["application-runtime", applicationId],
    queryFn: () => fetchApplicationRuntime(applicationId),
    refetchInterval: 10000,
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!validPorts) throw Error("APPLICATION_PUBLISHED_PORT_INVALID");
      const ports = rows.map((row) => {
        const value = row.value.trim();
        return {
          portName: row.portName,
          publishedPort: value ? Number(value) : null,
        };
      });
      return fetchJson<ApplicationDeploymentConfig>(
        `deployments/${applicationId}/published-ports`,
        { method: "PATCH", body: { expectedUpdatedAt: baseline.updatedAt, ports } },
      );
    },
    onSuccess: (value) => {
      setBaseline(value);
      setRows(rowsFor(value));
      setOpen(false);
      notice(t("slb.portSaved"));
      onSaved();
    },
  });
  useEffect(() => onDraftChange(dirty || save.isPending), [dirty, save.isPending, onDraftChange]);
  const update = (key: string, value: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, value } : row)));
  const edit = () => {
    if (disabled) return;
    reset();
    save.reset();
    setOpen(true);
  };
  const close = () => {
    reset();
    save.reset();
    setOpen(false);
  };
  useAutomationOpener("application.published-ports", edit, !disabled && rows.length > 0);
  useAutomationForm(
    "application.published-ports",
    open,
    applicationId,
    Object.fromEntries(rows.map((row) => [`publishedPorts.${row.key}`, row.value])),
    Object.fromEntries(
      rows.map((row) => [`publishedPorts.${row.key}`, (value: string) => update(row.key, value)]),
    ),
    close,
    () => {
      if (!validPorts) throw Error("AUTOMATION_FORM_INVALID");
      return save.mutateAsync();
    },
  );
  const actual =
    runtime.data?.services.flatMap((service) =>
      (service.ports ?? [])
        .filter((port) => port.publishedVerified && port.publishedPort && port.publishedHost)
        .map((port) => {
          const host = port.publishedHost ?? "";
          const address = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
          return `${port.protocol}://${address}:${port.publishedPort}`;
        }),
    ) ?? [];
  if (!rows.length && !actual.length) return null;
  const failure =
    save.error instanceof ApiError && save.error.errorCode === "APPLICATION_CONFIGURATION_CHANGED"
      ? t("slb.configurationChanged")
      : errorMessage(save.error, t);
  return (
    <div data-ops-guide-form={open ? "application.published-ports" : undefined}>
      <section className="ops-deployment-direct" aria-label={t("slb.directTitle")}>
        <header className="ops-deployment-direct__header">
          <h3>{t("slb.directTitle")}</h3>
          <div className="ops-deployment-direct__actions">
            {open ? (
              <div className="ops-row">
                <IqujiButton
                  compact
                  variant="secondary"
                  disabled={save.isPending}
                  onClick={close}
                  data-ops-guide-command="close"
                >
                  {t("common.cancel")}
                </IqujiButton>
                <IqujiButton
                  compact
                  loading={save.isPending}
                  disabled={disabled || !dirty || !validPorts}
                  onClick={() => save.mutate()}
                  data-ops-guide-command="submit"
                >
                  {t("common.save")}
                </IqujiButton>
              </div>
            ) : rows.length ? (
              <IqujiButton
                compact
                variant="secondary"
                disabled={disabled}
                onClick={edit}
                data-ops-guide-open="application.published-ports"
              >
                {t("common.edit")}
              </IqujiButton>
            ) : null}
          </div>
        </header>
        {save.error ? <RequestErrorNotice title={t("slb.saveFailed")} message={failure} /> : null}
        {runtime.error ? (
          <RequestErrorNotice
            title={t("slb.loadFailed")}
            message={errorMessage(runtime.error, t)}
          />
        ) : null}
        <div className="ops-deployment-direct__body">
          {rows.map((row) => (
            <div className="ops-deployment-port" key={row.key}>
              <div className="ops-deployment-port__identity">
                <strong>{row.label}</strong>
                <small>{t("slb.publishedPort")}</small>
              </div>
              <IqujiInput
                className="ops-deployment-port__input"
                aria-label={`${row.label} · ${t("slb.publishedPort")}`}
                type="number"
                min={1}
                max={65535}
                value={row.value}
                placeholder={t("slb.clearPort")}
                disabled={disabled || !open || save.isPending}
                data-ops-guide-field={`publishedPorts.${row.key}`}
                onChange={(event) => update(row.key, event.target.value)}
              />
            </div>
          ))}
          <div className="ops-deployment-direct__actual">
            <h4>{t("slb.actualPorts")}</h4>
            {runtime.error ? (
              <p>{t("slb.loadFailed")}</p>
            ) : actual.length ? (
              <ul className="ops-deployment-direct__endpoints">
                {[...new Set(actual)].map((url) => (
                  <li key={url}>
                    <code>{url}</code>
                    <CopyButton label={`${t("slb.actualPorts")} ${url}`} value={url} />
                  </li>
                ))}
              </ul>
            ) : (
              <p>{runtime.isPending ? t("common.loading") : t("slb.noPublishedPorts")}</p>
            )}
          </div>
          {rows.length ? (
            <p className="ops-deployment-direct__hint">{t("slb.directHint")}</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
