import { IqujiButton, IqujiEmptyState, IqujiMultiSelect } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray } from "react-hook-form";
import type { Server } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { type ConfigFormProps, FormSelect, FormText } from "./ApplicationFields";
import { fetchDeploymentEligibility } from "./api";
import { deploymentServerOptions, managerOptions } from "./deployment-eligibility";
import "./ApplicationRuntimeSection.css";
import "./ApplicationSourceSection.css";

export function ApplicationServicesSection({
  form,
  disabled,
  servers,
  applicationId,
}: ConfigFormProps & { servers: Server[]; applicationId: string }) {
  const { t } = useI18n();
  const rows = useFieldArray({ control: form.control, name: "services" });
  const scope = form.watch("eligibleServerIds") ?? [];
  const services = form.watch("services") ?? [];
  const deploymentManagerServerId = form.watch("deploymentManagerServerId");
  const currentOverlay = form.watch("overlayNetwork");
  const [advanced, setAdvanced] = useState(false);
  const eligibility = useQuery({
    queryKey: ["deployment-eligibility", applicationId, deploymentManagerServerId],
    queryFn: () => fetchDeploymentEligibility(applicationId, deploymentManagerServerId),
    enabled: Boolean(deploymentManagerServerId),
  });
  const facts = eligibility.isError ? undefined : eligibility.data;
  const options = deploymentServerOptions(servers, facts, scope, undefined, t);
  const addSlot = () => {
    const base = applicationId.toLowerCase().replaceAll("_", "-");
    const keys = new Set(services.map((s) => s.slotKey));
    const names = new Set(services.map((s) => s.serviceName));
    let index = 1;
    while (keys.has(`service-${index}`) || names.has(`${base}-${index}`)) index++;
    rows.append({
      slotKey: `service-${index}`,
      serviceName: `${base}-${index}`,
      serverId: "",
      replicas: 1,
    });
  };
  return (
    <div className="ops-form-stack">
      <section className="ops-form-section">
        <div className="ops-form-section__header">
          <h3 className="ops-form-section__title">{t("projects.placementTitle")}</h3>
          <p className="ops-form-section__description">{t("projects.placementDesc")}</p>
        </div>
        <div className="ops-form-grid">
          <FormSelect
            form={form}
            disabled={disabled}
            className="ops-col-span-2"
            name="deploymentManagerServerId"
            label={t("projects.deploymentManager")}
            options={managerOptions(servers, t)}
          />
          <Controller
            control={form.control}
            name="eligibleServerIds"
            render={({ field }) => (
              <IqujiMultiSelect
                emptyLabel={t("common.noOptions")}
                className="ops-col-span-2"
                label={t("projects.allowedDeployServers")}
                disabled={disabled}
                clearOptionLabel={t("projects.serverNone")}
                options={options.map((o) => ({
                  ...o,
                  disabled: o.disabled && !field.value.includes(o.value),
                }))}
                value={field.value}
                onChange={field.onChange}
                placeholder={t("projects.serverNone")}
              />
            )}
          />
        </div>
        <div className="ops-advanced-disclosure">
          <div className="ops-advanced-disclosure__bar">
            <IqujiButton
              variant="ghost"
              compact
              className="ops-advanced-disclosure__trigger"
              iconStart={
                <IqujiIcon
                  decorative
                  name={advanced ? "chevron-down" : "chevron-right"}
                  size={14}
                />
              }
              aria-expanded={advanced}
              aria-controls="application-placement-advanced"
              onClick={() => setAdvanced(!advanced)}
            >
              {advanced ? t("projects.advancedCollapse") : t("projects.advanced")}
            </IqujiButton>
            {!advanced && currentOverlay ? (
              <span className="ops-advanced-disclosure__hint">
                {t("projects.overlayNetwork")}: {currentOverlay}
              </span>
            ) : null}
          </div>
          {advanced ? (
            <div
              id="application-placement-advanced"
              className="ops-advanced-disclosure__body ops-form-grid"
            >
              <FormText
                form={form}
                disabled={disabled}
                name="overlayNetwork"
                label={t("projects.overlayNetwork")}
                placeholder={t("projects.overlayNetworkPlaceholder")}
              />
            </div>
          ) : null}
        </div>
        {eligibility.isError ? (
          <>
            <RequestErrorNotice
              title={t("projects.checkDeploymentEligibilityFailed")}
              message={errorMessage(eligibility.error)}
            />{" "}
            <IqujiButton compact variant="text" onClick={() => void eligibility.refetch()}>
              {t("projects.recheck")}
            </IqujiButton>
          </>
        ) : null}
      </section>

      <section className="ops-form-section">
        <div className="ops-section-heading">
          <h3 className="ops-form-section__title">{t("projects.configuredSlots")}</h3>
          <IqujiButton
            compact
            variant="secondary"
            disabled={disabled}
            iconStart={<IqujiIcon decorative name="plus" size={14} />}
            onClick={addSlot}
          >
            {t("projects.addService")}
          </IqujiButton>
        </div>
        {!rows.fields.length ? (
          <IqujiEmptyState
            title={t("projects.emptyServices")}
            body={t("projects.emptyServicesDesc")}
          />
        ) : (
          <div className="ops-flat-list">
            {rows.fields.map((row, index) => (
              <div className="ops-service-slot-row" key={row.id}>
                <div className="ops-service-slot-row__head">
                  <div className="ops-service-slot-row__identity">
                    <strong>
                      {services[index]?.serviceName ||
                        t("projects.serviceIndex", { index: index + 1 })}
                    </strong>
                    <span className="ops-muted ops-font-mono">{services[index]?.slotKey}</span>
                  </div>
                  <IqujiButton
                    compact
                    variant="ghost"
                    disabled={disabled}
                    iconStart={<IqujiIcon decorative name="trash" size={13} />}
                    onClick={() => rows.remove(index)}
                  >
                    {t("common.remove")}
                  </IqujiButton>
                </div>
                <div className="ops-form-grid">
                  {advanced && (
                    <FormText
                      form={form}
                      disabled={disabled}
                      name={`services.${index}.serviceName`}
                      label={t("projects.serviceName")}
                      required
                      placeholder={t("projects.serviceNamePlaceholder")}
                    />
                  )}
                  <FormSelect
                    form={form}
                    disabled={disabled}
                    name={`services.${index}.serverId`}
                    label={t("projects.serviceServer")}
                    options={[
                      { label: t("projects.serverNone"), value: "" },
                      ...deploymentServerOptions(
                        servers,
                        facts,
                        [services[index]?.serverId ?? ""],
                        scope,
                        t,
                      ),
                    ]}
                  />
                  {advanced && (
                    <FormText
                      form={form}
                      disabled={disabled}
                      name={`services.${index}.slotKey`}
                      label={t("projects.serviceSlotKey")}
                      help={t("projects.slotKeyDesc")}
                      required
                    />
                  )}
                  <FormText
                    form={form}
                    disabled={disabled}
                    name={`services.${index}.replicas`}
                    label={t("projects.serviceReplicas")}
                    type="number"
                    required
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
