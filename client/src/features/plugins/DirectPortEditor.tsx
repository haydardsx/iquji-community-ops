import { IqujiButton, IqujiInput } from "@iquji-community/web-component";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { fetchApplicationRuntime } from "@/features/projects/api";
import { ApiError, errorMessage, fetchJson } from "@/shared/api/client";
import { useAutomationForm, useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";

type PortRow = { key: string; label: string; portName?: string; slotKey?: string; value: string };
function rowsFor(config: ApplicationDeploymentConfig): PortRow[] {
  const runtime = config.swarmRuntime;
  if (runtime?.ports?.length)
    return runtime.ports.map((port) => ({
      key: `port:${port.name}`,
      label: `${port.name} · ${port.targetPort}/${port.protocol.toUpperCase()}`,
      portName: port.name,
      value: String(port.publishedPort || ""),
    }));
  if (!runtime?.containerPort) return [];
  return [
    {
      key: "default",
      label: `HTTP · ${runtime.containerPort}`,
      value: String(runtime.publishedPort || ""),
    },
    ...(runtime.services ?? []).map((service) => ({
      key: `slot:${service.slotKey}`,
      slotKey: service.slotKey,
      label: service.serviceName,
      value: String(service.publishedPort || ""),
    })),
  ];
}

export function DirectPortEditor({
  applicationId,
  config,
  onSaved,
  onDraftChange,
}: {
  applicationId: string;
  config: ApplicationDeploymentConfig;
  onSaved: () => void;
  onDraftChange: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const notice = useOperationNotice();
  const [open, setOpen] = useState(false);
  const [baseline, setBaseline] = useState(config);
  const incoming = useRef(config);
  const [rows, setRows] = useState(() => rowsFor(config));
  const dirty = JSON.stringify(rows) !== JSON.stringify(rowsFor(baseline));
  const validPorts = rows.every(({ value }) => {
    const port = value.trim();
    return !port || (/^\d+$/.test(port) && Number(port) <= 65535);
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
          ...(row.portName ? { portName: row.portName } : {}),
          ...(row.slotKey ? { slotKey: row.slotKey } : {}),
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
    reset();
    save.reset();
    setOpen(true);
  };
  const close = () => {
    reset();
    save.reset();
    setOpen(false);
  };
  useAutomationOpener("application.published-ports", edit, rows.length > 0);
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
  const failure =
    save.error instanceof ApiError && save.error.errorCode === "APPLICATION_CONFIGURATION_CHANGED"
      ? t("slb.configurationChanged")
      : errorMessage(save.error, t);
  return (
    <div data-ops-guide-form={open ? "application.published-ports" : undefined}>
      <section className="ops-slb-direct" aria-label={t("slb.directTitle")}>
        <header className="ops-slb-direct__header">
          <h3>{t("slb.directTitle")}</h3>
          <div className="ops-slb-direct__actions">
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
                  disabled={!dirty}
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
                onClick={edit}
                data-ops-guide-open="application.published-ports"
              >
                {t("common.edit")}
              </IqujiButton>
            ) : null}
          </div>
        </header>
        <div className="ops-slb-direct__body">
          {save.error ? <RequestErrorNotice title={t("slb.saveFailed")} message={failure} /> : null}
          <div className="ops-slb-port-list">
            {rows.map((row) => (
              <div className="ops-slb-port" key={row.key}>
                <div className="ops-slb-port__identity">
                  <strong>{row.label}</strong>
                  <small>{t("slb.publishedPort")}</small>
                </div>
                <IqujiInput
                  className="ops-slb-port__input"
                  aria-label={`${row.label} · ${t("slb.publishedPort")}`}
                  type="number"
                  min={0}
                  max={65535}
                  value={row.value}
                  placeholder={t("slb.clearPort")}
                  disabled={!open || save.isPending}
                  data-ops-guide-field={`publishedPorts.${row.key}`}
                  onChange={(event) => update(row.key, event.target.value)}
                />
              </div>
            ))}
          </div>
          {!rows.length ? (
            <div className="ops-slb-direct__empty">
              <p>{t("slb.directEmpty")}</p>
              <IqujiButton
                compact
                variant="ghost"
                onClick={() =>
                  void navigate({
                    to: "/plugins",
                    search: (previous) => ({
                      ...previous,
                      pluginId: "iquops-deploy",
                      deploymentId: applicationId,
                      tab: "deployments",
                      section: "container",
                      routeId: undefined,
                    }),
                  })
                }
              >
                {t("slb.configureContainerPorts")}
              </IqujiButton>
            </div>
          ) : null}
          {rows.length || actual.length ? (
            <div className="ops-slb-direct__actual">
              <h4>{t("slb.actualPorts")}</h4>
              {runtime.error ? (
                <RequestErrorNotice
                  title={t("slb.loadFailed")}
                  message={errorMessage(runtime.error, t)}
                />
              ) : actual.length ? (
                <div className="ops-stack">
                  {[...new Set(actual)].map((url) => (
                    <code key={url}>{url}</code>
                  ))}
                </div>
              ) : (
                <p className="ops-muted">{t("slb.noPublishedPorts")}</p>
              )}
            </div>
          ) : null}
          {rows.length ? <p className="ops-slb-direct__hint">{t("slb.directHint")}</p> : null}
        </div>
      </section>
    </div>
  );
}
