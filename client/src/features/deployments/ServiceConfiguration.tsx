import { IqujiButton, IqujiIconButton, IqujiInput } from "@iquji-community/web-component";
import { useState } from "react";
import type { DeploymentService } from "@/contracts/types";
import { selectedReady, useServerChecks } from "@/features/projects/deployment-eligibility";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { ConfigurationSection, type EditorProps, SaveSection } from "./ConfigurationSection";
import { DeploymentServerPicker } from "./DeploymentServerPicker";
import { PlanStep } from "./DeploymentSetupCard";
import { useDeploymentDraft } from "./deployment-draft";
import {
  addService,
  selectServers,
  serviceNameErrors,
  serviceReferences,
  serviceServerIds,
} from "./services";
import "./service-cards.css";

export function ServiceConfiguration(props: EditorProps) {
  const { t } = useI18n();
  const { servers, config } = props;
  const services = config.services ?? [];
  const ids = [...new Set(services.map((service) => service.serverId))];
  return (
    <ConfigurationSection
      editor={props}
      title={t("deploymentConfig.services")}
      guide="deployment.services"
      summary={
        ids.length ? (
          ids.map((id) => (
            <div key={id} className="ops-deploy-service-summary">
              <span>
                {id
                  ? (servers.find((server) => server.id === id)?.name ??
                    t("projects.invalidServerScope"))
                  : t("deploymentConfig.unassigned")}
              </span>
              <div>
                {services
                  .filter((service) => service.serverId === id)
                  .map((service) => (
                    <strong key={service.slotKey}>{service.serviceName}</strong>
                  ))}
              </div>
            </div>
          ))
        ) : (
          <span className="ops-muted">{t("deploymentConfig.noServices")}</span>
        )
      }
    >
      <ServicesEditor {...props} />
    </ConfigurationSection>
  );
}

function ServicesEditor({ deploymentId, config, servers, saving, onSave, onEdit }: EditorProps) {
  const { t } = useI18n();
  const [step, setStep] = useDeploymentDraft(deploymentId, "services.step", 1);
  const [services, setServices] = useDeploymentDraft(
    deploymentId,
    "services.rows",
    config.services ?? [],
  );
  const [references, setReferences] = useState<string[]>([]);
  const ids = serviceServerIds(services);
  const kind = config.runtimeKind ?? "docker";
  const multiple = kind === "swarm";
  const basic = useServerChecks(deploymentId, "service", kind);
  const ready =
    !basic.isError &&
    services.every((service) => !!service.serverId) &&
    selectedReady(ids, basic.data?.servers) &&
    ids.every((id) => servers.some((s) => s.id === id)) &&
    (multiple || ids.length === 1);
  const errors = serviceNameErrors(services);
  const replace = (next: DeploymentService[]) => {
    const removed = services.filter((s) => !next.some((item) => item.slotKey === s.slotKey));
    const blocked = serviceReferences(config, removed);
    setReferences(blocked);
    if (!blocked.length) setServices(next);
  };
  const nameOf = (id: string) =>
    servers.find((server) => server.id === id)?.name ?? t("projects.invalidServerScope");
  return (
    <fieldset className="ops-deployment-setup__form" disabled={saving}>
      <PlanStep
        number={1}
        title={t(multiple ? "deploymentSetup.targetServers" : "deploymentSetup.targetServer")}
        value={ids.map(nameOf).join(" · ")}
        active={step === 1}
        onEdit={() => {
          setReferences([]);
          setStep(1);
        }}
      >
        <DeploymentServerPicker
          deploymentId={deploymentId}
          phase="service"
          runtimeKind={kind}
          servers={servers}
          disabled={saving}
          selected={ids}
          multiple={multiple}
          onChange={(values) => replace(selectServers(services, values, deploymentId, multiple))}
        />
      </PlanStep>
      {step === 2 && (
        <PlanStep
          number={2}
          title={t("deploymentConfig.serviceNames")}
          active
          onEdit={() => setStep(2)}
        >
          <ServiceCards
            deploymentId={deploymentId}
            ids={ids}
            nameOf={nameOf}
            services={services}
            errors={errors}
            onChange={replace}
          />
          {!ready && !basic.isLoading && (
            <span className="ops-field-error">{t("deploymentSetup.environmentHint")}</span>
          )}
        </PlanStep>
      )}
      {references.length > 0 && (
        <p className="ops-field-error" role="alert">
          {t("deploymentConfig.referenced", { keys: references.join("、") })}
        </p>
      )}
      {step === 1 ? (
        <div className="ops-deployment-setup__actions">
          <IqujiButton
            disabled={!ready || saving}
            onClick={() => {
              setReferences([]);
              setStep(2);
            }}
          >
            {t("deploymentSource.next")}
          </IqujiButton>
        </div>
      ) : (
        <SaveSection
          command="deployment.services.save"
          saving={saving}
          disabled={!ready || errors.size > 0}
          onSave={async () => {
            await onSave({
              services: services.map((row) => ({
                ...row,
                serviceName: row.serviceName.trim(),
                replicas: config.swarmRuntime?.replicas?.[row.slotKey] ?? 1,
              })),
            });
            onEdit(false);
          }}
        />
      )}
    </fieldset>
  );
}

function selectName(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

export function ServiceCards({
  deploymentId,
  ids,
  nameOf,
  services,
  errors,
  onChange,
}: {
  deploymentId: string;
  ids: string[];
  nameOf: (id: string) => string;
  services: DeploymentService[];
  errors: ReturnType<typeof serviceNameErrors>;
  onChange: (services: DeploymentService[]) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<DeploymentService & { added?: boolean }>();
  const rename = (slot: string, serviceName: string) =>
    onChange(services.map((row) => (row.slotKey === slot ? { ...row, serviceName } : row)));
  const remove = (slot: string) => onChange(services.filter((row) => row.slotKey !== slot));
  const add = (id: string) => {
    const next = addService(services, id, deploymentId);
    onChange(next);
    setEditing({ ...next[next.length - 1], added: true });
  };
  return (
    <div className="ops-service-cards">
      {ids.map((id) => {
        const group = services.filter((row) => row.serverId === id);
        const server = nameOf(id);
        return (
          <fieldset key={id} className="ops-service-cards__group">
            <legend>
              <OpsIcon decorative name="server" size={15} />
              {server}
            </legend>
            <div className="ops-service-cards__grid">
              {group.map(({ slotKey, serviceName }, index) => {
                const active = editing?.slotKey === slotKey;
                const error = errors.get(slotKey);
                const label = `${server} · ${t("projects.serviceName")} ${index + 1}`;
                const errorId = `service-name-error-${slotKey}`;
                const finish = (cancel: boolean) => {
                  if (!active || (!cancel && error)) return;
                  if (cancel && editing.added && group.length > 1) remove(slotKey);
                  else rename(slotKey, cancel ? editing.serviceName : serviceName.trim());
                  setEditing(undefined);
                };
                return (
                  <div key={slotKey} className="ops-service-cards__item">
                    <div
                      className="ops-service-cards__card"
                      data-editing={active || undefined}
                      data-error={error || undefined}
                    >
                      {active ? (
                        <>
                          <IqujiInput
                            ref={selectName}
                            aria-label={label}
                            aria-invalid={!!error}
                            aria-describedby={error ? errorId : undefined}
                            value={serviceName}
                            onChange={(event) => rename(slotKey, event.currentTarget.value)}
                            onKeyDown={(event) => {
                              if (
                                event.nativeEvent.isComposing ||
                                !["Enter", "Escape"].includes(event.key)
                              )
                                return;
                              event.stopPropagation();
                              event.preventDefault();
                              finish(event.key === "Escape");
                            }}
                          />
                          <IqujiIconButton
                            compact
                            className="ops-service-cards__confirm"
                            label={t("common.confirm")}
                            disabled={!!error}
                            icon={<OpsIcon decorative name="check" size={16} />}
                            onClick={() => finish(false)}
                          />
                          <IqujiIconButton
                            compact
                            label={t("common.cancel")}
                            icon={<OpsIcon decorative name="close" size={15} />}
                            onClick={() => finish(true)}
                          />
                        </>
                      ) : (
                        <>
                          <IqujiButton
                            variant="ghost"
                            className="ops-service-cards__rename"
                            aria-label={`${t("common.rename")} ${serviceName.trim() || label}`}
                            aria-describedby={error ? errorId : undefined}
                            allowLabelWrap
                            onClick={() => setEditing({ slotKey, serviceName, serverId: id })}
                          >
                            <OpsIcon decorative name="container" size={17} />
                            <span>{serviceName.trim() || t("projects.serviceName")}</span>
                            <OpsIcon decorative name="pencil" size={14} />
                          </IqujiButton>
                          {group.length > 1 && (
                            <IqujiIconButton
                              compact
                              className="ops-service-cards__remove"
                              label={`${t("common.remove")} ${serviceName.trim() || label}`}
                              icon={<OpsIcon decorative name="trash" size={15} />}
                              onClick={() => remove(slotKey)}
                            />
                          )}
                        </>
                      )}
                    </div>
                    {error && (
                      <span className="ops-field-error" id={errorId} role="alert">
                        {t(error)}
                      </span>
                    )}
                  </div>
                );
              })}
              <IqujiButton
                variant="ghost"
                className="ops-service-cards__add"
                iconStart={<OpsIcon decorative name="plus" size={15} />}
                aria-label={`${t("deploymentConfig.addService")} · ${server}`}
                onClick={() => add(id)}
              >
                {t("deploymentConfig.addService")}
              </IqujiButton>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
