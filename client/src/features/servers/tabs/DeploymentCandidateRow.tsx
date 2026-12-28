import { IqujiAlert, IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useEffect, useId, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { type OpsMessageKey, type TranslateFn, useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";

type DeploymentService = {
  serviceName: string;
  image?: string;
  status?: string;
  volumes?: { source: string; target: string }[];
};

export type DeploymentCandidate = {
  applicationId: string;
  parentApplicationId?: string;
  applicationName?: string;
  deploymentName?: string;
  projectId?: string;
  projectName?: string;
  revision: string;
  localRevision?: string;
  differences?: string[];
  conflict?: string | boolean;
  importState?: string;
  missingNodes?: string[];
  missingBindings?: string[];
  services?: DeploymentService[];
};

export function DeploymentServiceSummary({ service }: { service: DeploymentService }) {
  const { t } = useI18n();
  return (
    <div className="ops-deployment-service">
      <RecordSnippet inline value={service.serviceName} label={t("projects.serviceName")} />
      {service.image && (
        <RecordSnippet inline value={service.image} label={t("projects.imageReference")} />
      )}
      {service.status && <span>{service.status}</span>}
    </div>
  );
}

export function deploymentDisplayName(candidate: DeploymentCandidate, t: TranslateFn) {
  const id = candidate.applicationId;
  const service = candidate.services?.find(
    (s) =>
      s.serviceName &&
      !s.serviceName.includes(id) &&
      !/[a-f0-9]{16}|[a-f0-9]{8}-[a-f0-9]{4}-/i.test(s.serviceName),
  );
  const image = candidate.services
    ?.find((s) => s.image)
    ?.image?.split("@")[0]
    .split("/")
    .at(-1);
  const name =
    (candidate.applicationName !== id && candidate.applicationName) ||
    service?.serviceName ||
    image ||
    t("servers.discoveryUnnamed", { id: id.slice(-8) });
  return candidate.deploymentName ? `${name} / ${candidate.deploymentName}` : name;
}

const configLabels: Record<string, OpsMessageKey> = {
  sourceConfig: "servers.discoverySource",
  deploymentManagerServerId: "projects.deploymentManager",
  buildServerId: "projects.buildServer",
  services: "deploymentConfig.services",
  containerConfig: "projects.containerSettings",
  swarmRuntime: "deploymentConfig.runtime",
  environmentVariables: "servers.discoveryEnvironment",
  outputVariables: "apps.varOutputs",
  deliveryConfig: "servers.discoveryDelivery",
  "sourceConfig.authSecretRef": "servers.discoverySourceAuth",
  "deliveryConfig.registrySync.registrySecretRef": "servers.discoveryRegistryAuth",
  "sourceConfig.command": "servers.discoverySourceCommand",
  "containerConfig.command": "projects.command",
  "containerConfig.initializeCommand": "projects.initializeCommand",
  "containerConfig.healthCommand": "projects.healthCommand",
  "containerConfig.logCommand": "projects.logCommand",
};

const importStateLabels: Record<string, OpsMessageKey> = {
  managed: "servers.discoveryManaged",
  legacy: "servers.discoveryLegacy",
  create: "servers.discoveryCreate",
  update: "servers.discoveryUpdate",
  conflict: "servers.discoveryStateConflict",
};

function configLabel(key: string, t: TranslateFn) {
  if (Object.hasOwn(configLabels, key)) return t(configLabels[key]);
  const group = key.split(".")[0];
  if (
    (group === "environmentVariables" || group === "outputVariables") &&
    key.length > group.length + 1
  )
    return `${t(configLabels[group])} · ${key.slice(group.length + 1)}`;
  return key;
}

export function DeploymentCandidateRow({
  candidate,
  canAdopt = true,
  expanded,
  onAdopt,
  onConfigure,
}: {
  candidate: DeploymentCandidate;
  canAdopt?: boolean;
  expanded?: boolean;
  onAdopt: () => void;
  onConfigure: () => void;
}) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(Boolean(expanded));
  const detailsId = useId();
  useEffect(() => setDetailsOpen(Boolean(expanded)), [expanded]);
  const name = deploymentDisplayName(candidate, t);
  const services = candidate.services ?? [];
  const volumes = new Map(
    services.flatMap((s) => s.volumes ?? []).map((v) => [`${v.source} → ${v.target}`, v]),
  );
  const pending = (candidate.missingBindings ?? []).map((key) => configLabel(key, t));
  const missingNodes = candidate.missingNodes ?? [];
  const conflict = candidate.importState === "conflict";
  const state = candidate.importState ?? "";
  const stateLabel = Object.hasOwn(importStateLabels, state) ? importStateLabels[state] : undefined;
  return (
    <li className="ops-deployment-row">
      <div className="ops-deployment-row__heading">
        <div className="ops-deployment-row__title">
          <span className="ops-deployment-row__icon">
            <IqujiIcon decorative name="network" size={15} />
          </span>
          <div className="ops-deployment-row__identity">
            <strong title={name}>{name}</strong>
            {candidate.projectName && (
              <span title={candidate.projectName}>{candidate.projectName}</span>
            )}
          </div>
        </div>
        {stateLabel && (
          <IqujiBadge
            className="ops-deployment-row__status"
            data-state={state}
            tone={
              state === "managed"
                ? "success"
                : conflict || state === "update"
                  ? "warning"
                  : "neutral"
            }
          >
            {t(stateLabel)}
          </IqujiBadge>
        )}
      </div>
      <div className="ops-deployment-row__meta">
        <span>
          <span>{t("servers.discoveryServices")}</span>
          <strong>{t("servers.discoveryServiceValue", { count: services.length })}</strong>
        </span>
        {candidate.deploymentName && (
          <span>
            <span>{t("servers.discoveryDeploymentEnvironment")}</span>
            <strong title={candidate.deploymentName}>{candidate.deploymentName}</strong>
          </span>
        )}
      </div>
      {(pending.length > 0 || missingNodes.length > 0) && (
        <p className="ops-deployment-row__note">
          {t("servers.discoveryMissing")} · {pending.join(", ")}
          {missingNodes.map((id, index) => (
            <span key={id}>
              {index || pending.length ? ", " : ""}
              {t("servers.discoveryNode", { id: "" })}
              <RecordSnippet inline value={id} label={t("projects.artifactNode")} />
            </span>
          ))}
        </p>
      )}
      {conflict && (
        <IqujiAlert tone="warning" title={t("servers.discoveryConflict")}>
          {typeof candidate.conflict === "string" && errorMessage(new Error(candidate.conflict), t)}
          {candidate.differences?.length ? (
            <div>{candidate.differences.map((key) => configLabel(key, t)).join(", ")}</div>
          ) : null}
        </IqujiAlert>
      )}
      <div className="ops-deployment-row__controls">
        <IqujiButton
          compact
          variant="ghost"
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={() => setDetailsOpen((open) => !open)}
          iconEnd={
            <IqujiIcon decorative name={detailsOpen ? "chevron-down" : "chevron-right"} size={13} />
          }
        >
          {t("servers.discoveryDetails")}
        </IqujiButton>
        {canAdopt && ["create", "update", "legacy"].includes(candidate.importState ?? "") && (
          <IqujiButton
            compact
            variant="secondary"
            data-ops-guide-action="server_deployment_adopt"
            data-ops-guide-application={candidate.applicationId}
            onClick={onAdopt}
          >
            {t("servers.discoveryAdopt")}
          </IqujiButton>
        )}
        {candidate.importState === "managed" && (
          <IqujiButton compact variant="secondary" onClick={onConfigure}>
            {t("servers.discoveryConfigure")}
          </IqujiButton>
        )}
      </div>
      <div className="ops-deployment-details" id={detailsId} hidden={!detailsOpen}>
        <dl>
          <dt>{t("servers.discoveryId")}</dt>
          <dd>
            <RecordSnippet
              inline
              value={candidate.applicationId}
              label={t("servers.discoveryId")}
            />
          </dd>
          {candidate.parentApplicationId &&
            candidate.parentApplicationId !== candidate.applicationId && (
              <>
                <dt>{t("servers.discoveryOwner")}</dt>
                <dd>
                  <RecordSnippet
                    inline
                    value={candidate.parentApplicationId}
                    label={t("servers.discoveryOwner")}
                  />
                </dd>
              </>
            )}
          {services.length > 0 && (
            <>
              <dt>{t("servers.discoveryServices")}</dt>
              <dd>
                {services.map((s) => (
                  <DeploymentServiceSummary key={s.serviceName} service={s} />
                ))}
              </dd>
            </>
          )}
          {volumes.size > 0 && (
            <>
              <dt>{t("servers.discoveryVolumes")}</dt>
              <dd>
                {[...volumes].map(([key, v]) => (
                  <div key={key}>
                    <RecordSnippet inline value={v.source} label={t("projects.volumeName")} />
                    {" → "}
                    <RecordSnippet inline value={v.target} label={t("projects.mountTarget")} />
                  </div>
                ))}
              </dd>
            </>
          )}
          {candidate.localRevision && (
            <>
              <dt>{t("servers.discoveryLocalRevision")}</dt>
              <dd>
                <RecordSnippet
                  inline
                  value={candidate.localRevision}
                  label={t("servers.discoveryLocalRevision")}
                />
              </dd>
            </>
          )}
          {candidate.revision && (
            <>
              <dt>{t("servers.discoveryRevision")}</dt>
              <dd>
                <RecordSnippet
                  inline
                  value={candidate.revision}
                  label={t("servers.discoveryRevision")}
                />
              </dd>
            </>
          )}
        </dl>
      </div>
    </li>
  );
}
