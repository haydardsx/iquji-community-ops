import {
  IqujiButton,
  IqujiField,
  IqujiIconButton,
  IqujiInput,
  IqujiMultiSelect,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useState } from "react";
import type { GatewayRouteConfig, GatewayRouteInput } from "@/contracts/gateway";
import type { Domain } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { forwardingTargets, trafficShare, validPaths } from "./gateway-route-draft";
import type { GatewayPrefill } from "./TinySLBWorkspace";
import "./gateway-route-dialog.css";

export type GatewayApplicationOption = { id: string; name: string };
export type GatewayUpstreamDraft = GatewayRouteInput["upstreams"][number];

export function GatewayRouteDialog({
  route,
  applications,
  entries,
  onChoose,
  chooseRequired,
  domains,
  prefill,
  busy,
  onClose,
  onSave,
}: {
  route?: GatewayRouteConfig;
  applications: GatewayApplicationOption[];
  domains: Domain[];
  prefill?: GatewayPrefill;
  entries: GatewayRouteConfig[];
  onChoose: (route?: GatewayRouteConfig) => void;
  chooseRequired: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (input: GatewayRouteInput) => void;
}) {
  const { t } = useI18n();
  const [applicationId, setApplicationId] = useState(
    route?.applicationId ?? prefill?.applicationId ?? "",
  );
  const [name, setName] = useState(route?.name ?? prefill?.name ?? prefill?.applicationName ?? "");
  const [domainIds, setDomainIds] = useState<string[]>(route?.domainIds ?? []);
  type Rule = GatewayRouteInput["rules"][number];
  const [paths, setPaths] = useState<Array<Rule & { key: string }>>(() =>
    (route?.rules ?? [{ path: "/", pathHandling: "preserve" as const }]).map((item) => ({
      ...item,
      key: crypto.randomUUID(),
    })),
  );
  const changePath = (key: string, patch: Partial<Rule>) =>
    setPaths((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const [upstreams, setUpstreams] = useState<GatewayUpstreamDraft[]>(
    () =>
      forwardingTargets(route, prefill) ?? [
        {
          id: crypto.randomUUID(),
          name: t("gatewayWorkspace.targetNameDefault", { count: 1 }),
          address: "",
          port: 80,
          protocol: "http",
          weight: 1,
        },
      ],
  );
  const [localError, setLocalError] = useState("");

  const updateUpstream = (id: string, patch: Partial<GatewayUpstreamDraft>) =>
    setUpstreams((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  const addUpstream = () =>
    setUpstreams((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        name: t("gatewayWorkspace.targetNameDefault", { count: current.length + 1 }),
        protocol: "http",
        address: "",
        port: 80,
        weight: 1,
      },
    ]);
  const save = () => {
    const application = applications.find((item) => item.id === applicationId);
    if (!application) {
      setLocalError(t("gatewayWorkspace.selectApplication"));
      return;
    }
    if (
      !domainIds.length ||
      domainIds.length > 100 ||
      !domainIds.every((id) => domains.some((domain) => domain.id === id))
    ) {
      setLocalError(t("gatewayWorkspace.selectDomain"));
      return;
    }
    if (
      !upstreams.length ||
      upstreams.some(
        (item) =>
          !item.address.trim() ||
          /[\s/?#@]/.test(item.address.trim()) ||
          !Number.isInteger(item.port) ||
          item.port < 1 ||
          item.port > 65535,
      )
    ) {
      setLocalError(t("gatewayWorkspace.targetRequired"));
      return;
    }
    if (
      upstreams.some(
        (item) => !Number.isInteger(item.weight) || item.weight < 1 || item.weight > 1000,
      )
    ) {
      setLocalError(t("gatewayWorkspace.weightInvalid"));
      return;
    }
    if (!validPaths(paths.map((item) => item.path.trim()))) {
      setLocalError(t("gatewayWorkspace.pathInvalid"));
      return;
    }
    onSave({
      applicationId: application.id,
      applicationName: application.name,
      name: name.trim() || application.name,
      domainIds,
      upstreams: upstreams.map((item) => ({
        ...item,
        name: item.name.trim(),
        address: item.address.trim(),
      })),
      rules: paths.map(({ path, pathHandling }) => ({ path: path.trim(), pathHandling })),
    });
  };

  return (
    <FormDialog
      className="ops-gateway-route-dialog"
      open
      title={t(route ? "gatewayWorkspace.editRoute" : "gatewayWorkspace.newRoute")}
      description={t(prefill ? "gatewayWorkspace.prefillNotice" : "gatewayWorkspace.draftHint")}
      closeLabel={t("common.close")}
      width="min(94vw, 760px)"
      actions={
        <>
          <IqujiButton compact variant="secondary" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            compact
            disabled={chooseRequired || !domains.length}
            loading={busy}
            onClick={save}
          >
            {t("gatewayWorkspace.saveDraft")}
          </IqujiButton>
        </>
      }
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <div className="ops-gateway-route-form">
        {prefill && entries.length > 0 && (
          <IqujiField label={t("gatewayWorkspace.selectEntry")} required>
            <IqujiSelect
              value={chooseRequired ? null : (route?.id ?? "new")}
              placeholder={t("gatewayWorkspace.chooseEntry")}
              disabled={busy}
              options={[
                ...entries.map((item) => ({
                  value: item.id,
                  label: [item.name, ...item.rules.map((rule) => rule.path)].join(" · "),
                  disabled: item.status === "pending",
                })),
                { value: "new", label: t("gatewayWorkspace.addRoute") },
              ]}
              onValueChange={(id) => {
                if (id === "new") onChoose();
                else {
                  const selected = entries.find(
                    (item) => item.id === id && item.status !== "pending",
                  );
                  if (selected) onChoose(selected);
                }
              }}
            />
          </IqujiField>
        )}
        {!chooseRequired && (
          <>
            <div className="ops-gateway-route-form__identity">
              <IqujiField label={t("gatewayWorkspace.application")} required>
                <IqujiSelect
                  disabled={Boolean(route || prefill)}
                  value={applicationId || null}
                  placeholder={t("gatewayWorkspace.selectApplication")}
                  options={applications.map((item) => ({ value: item.id, label: item.name }))}
                  onValueChange={(value) => setApplicationId(value ?? "")}
                />
              </IqujiField>
              <IqujiField label={t("gatewayWorkspace.routeName")}>
                <IqujiInput value={name} onChange={(event) => setName(event.currentTarget.value)} />
              </IqujiField>
            </div>
            <IqujiMultiSelect
              className="ops-gateway-route-form__domains"
              label={t("gatewayWorkspace.domains")}
              emptyLabel={t("gatewayWorkspace.noBoundDomains")}
              clearLabel={t("domains.clear")}
              value={domainIds}
              options={domains.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={setDomainIds}
            />
            <div className="ops-gateway-route-divider" aria-hidden="true" />
            <section className="ops-gateway-upstreams" aria-label={t("gatewayWorkspace.path")}>
              <header>
                <h3>{t("gatewayWorkspace.path")}</h3>
                <IqujiButton
                  compact
                  variant="secondary"
                  iconStart={<OpsIcon decorative name="plus" size={12} strokeWidth={2} />}
                  disabled={paths.length >= 100}
                  onClick={() =>
                    setPaths((items) => [
                      ...items,
                      { key: crypto.randomUUID(), path: "", pathHandling: "preserve" },
                    ])
                  }
                >
                  {t("gatewayWorkspace.addPath")}
                </IqujiButton>
              </header>
              {paths.map(({ key, path, pathHandling }) => (
                <div
                  key={key}
                  className="ops-gateway-route-form__path"
                  data-removable={paths.length > 1 ? "true" : undefined}
                >
                  <IqujiInput
                    aria-label={t("gatewayWorkspace.path")}
                    value={path}
                    placeholder="/"
                    onChange={(event) => changePath(key, { path: event.currentTarget.value })}
                  />
                  <IqujiSelect
                    aria-label={t("gatewayWorkspace.pathHandling")}
                    value={pathHandling}
                    options={[
                      { value: "preserve", label: t("gatewayWorkspace.preservePath") },
                      { value: "strip_prefix", label: t("gatewayWorkspace.stripPrefix") },
                    ]}
                    onValueChange={(value) => {
                      if (value === "preserve" || value === "strip_prefix")
                        changePath(key, { pathHandling: value });
                    }}
                  />
                  {paths.length > 1 && (
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      label={t("gatewayWorkspace.removePath")}
                      icon={<OpsIcon decorative name="trash" size={15} />}
                      onClick={() => setPaths((items) => items.filter((item) => item.key !== key))}
                    />
                  )}
                </div>
              ))}
            </section>
            <div className="ops-gateway-route-divider" aria-hidden="true" />
            <section className="ops-gateway-upstreams" aria-label={t("gatewayWorkspace.targets")}>
              <header>
                <div>
                  <h3>{t("gatewayWorkspace.targets")}</h3>
                  <p>{t("gatewayWorkspace.targetsHint")}</p>
                </div>
                <IqujiButton
                  compact
                  variant="secondary"
                  iconStart={<OpsIcon decorative name="plus" size={12} strokeWidth={2} />}
                  disabled={upstreams.length >= 100}
                  onClick={addUpstream}
                >
                  {t("gatewayWorkspace.addTarget")}
                </IqujiButton>
              </header>
              {upstreams.map((item) => (
                <div className="ops-gateway-upstream" key={item.id}>
                  <IqujiField label={t("gatewayWorkspace.targetName")}>
                    <IqujiInput
                      value={item.name}
                      onChange={(event) =>
                        updateUpstream(item.id, { name: event.currentTarget.value })
                      }
                    />
                  </IqujiField>
                  <IqujiField label={t("gatewayWorkspace.protocol")}>
                    <IqujiSelect
                      value={item.protocol}
                      options={[
                        { value: "http", label: "HTTP" },
                        { value: "https", label: "HTTPS" },
                      ]}
                      onValueChange={(value) => {
                        if (value === "http" || value === "https")
                          updateUpstream(item.id, { protocol: value });
                      }}
                    />
                  </IqujiField>
                  <IqujiField
                    label={t("gatewayWorkspace.address")}
                    className="ops-gateway-upstream__address"
                    required
                  >
                    <IqujiInput
                      value={item.address}
                      onChange={(event) =>
                        updateUpstream(item.id, { address: event.currentTarget.value })
                      }
                    />
                  </IqujiField>
                  <IqujiField label={t("gatewayWorkspace.port")} required>
                    <IqujiInput
                      inputMode="numeric"
                      value={item.port ? String(item.port) : ""}
                      onChange={(event) => {
                        const port = Number(event.currentTarget.value);
                        updateUpstream(item.id, { port: Number.isInteger(port) ? port : 0 });
                      }}
                    />
                  </IqujiField>
                  <IqujiField label={t("gatewayWorkspace.weight")}>
                    <IqujiInput
                      inputMode="numeric"
                      value={item.weight ? String(item.weight) : ""}
                      onChange={(event) => {
                        const weight = Number(event.currentTarget.value);
                        updateUpstream(item.id, { weight: Number.isInteger(weight) ? weight : 0 });
                      }}
                    />
                  </IqujiField>
                  {upstreams.length > 1 && (
                    <div className="ops-gateway-target-share">
                      <span>{trafficShare(item, upstreams)}</span>
                      <IqujiIconButton
                        compact
                        variant="ghost"
                        label={t("common.remove")}
                        icon={<OpsIcon decorative name="trash" size={15} />}
                        onClick={() =>
                          setUpstreams((items) => items.filter((target) => target.id !== item.id))
                        }
                      />
                    </div>
                  )}
                </div>
              ))}
            </section>
          </>
        )}
        {localError ? (
          <p className="ops-field-error" role="alert">
            {localError}
          </p>
        ) : null}
      </div>
    </FormDialog>
  );
}
