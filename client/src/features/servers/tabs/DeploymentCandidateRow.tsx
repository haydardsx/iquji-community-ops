import { IqujiAlert, IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { errorMessage } from "@/shared/api/client";
import { type OpsMessageKey, type TranslateFn, useI18n } from "@/shared/i18n";

export type DeploymentCandidate = {
  applicationId: string;
  applicationName?: string;
  projectId?: string;
  projectName?: string;
  revision: string;
  localRevision?: string;
  routeStatus?: string;
  differences?: string[];
  conflict?: string | boolean;
  importState?: string;
  missingNodes?: string[];
  missingBindings?: string[];
  services?: {
    serviceName: string;
    image?: string;
    volumes?: { source: string; target: string }[];
  }[];
  routes?: { domains?: { name: string }[] }[];
};

function candidateDomains(candidate: DeploymentCandidate) {
  return [...new Set(candidate.routes?.flatMap((r) => r.domains?.map((d) => d.name) ?? []) ?? [])];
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
  return (
    (candidate.applicationName !== id && candidate.applicationName) ||
    candidateDomains(candidate)[0] ||
    service?.serviceName ||
    image ||
    t("servers.discoveryUnnamed", { id: id.slice(-8) })
  );
}

const configLabels: Record<string, OpsMessageKey> = {
  sourceConfig: "servers.discoverySource",
  deploymentManagerServerId: "projects.deploymentManager",
  buildServerId: "projects.buildServer",
  gatewayServerId: "projects.gatewayServer",
  swarmRuntime: "apps.tabRuntime",
  placement: "projects.placementTitle",
  environmentVariables: "servers.discoveryEnvironment",
  outputVariables: "apps.varOutputs",
  deliveryConfig: "servers.discoveryDelivery",
  "sourceConfig.authSecretRef": "servers.discoverySourceAuth",
  "deliveryConfig.registrySync.registrySecretRef": "servers.discoveryRegistryAuth",
  "sourceConfig.command": "servers.discoverySourceCommand",
  "swarmRuntime.command": "projects.command",
  "swarmRuntime.initializeCommand": "projects.initializeCommand",
  "swarmRuntime.healthCommand": "projects.healthCommand",
  "swarmRuntime.logCommand": "projects.logCommand",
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
  onAdopt,
  onConfigure,
}: {
  candidate: DeploymentCandidate;
  onAdopt: () => void;
  onConfigure: () => void;
}) {
  const { t } = useI18n();
  const name = deploymentDisplayName(candidate, t);
  const domains = candidateDomains(candidate);
  const services = candidate.services ?? [];
  const volumes = [
    ...new Set(services.flatMap((s) => s.volumes?.map((v) => `${v.source} → ${v.target}`) ?? [])),
  ];
  const pending = [
    ...(candidate.missingBindings ?? []).map((key) => configLabel(key, t)),
    ...(candidate.missingNodes ?? []).map((id) => t("servers.discoveryNode", { id })),
  ];
  const conflict = candidate.importState === "conflict";
  return (
    <li className="ops-deployment-row">
      <div className="ops-deployment-row__heading">
        <div className="ops-deployment-row__title">
          <IqujiIcon decorative name="boxes" size={16} />
          <strong title={name}>{name}</strong>
        </div>
        {candidate.importState === "managed" && (
          <IqujiBadge tone="success">{t("servers.discoveryManaged")}</IqujiBadge>
        )}
        {candidate.importState === "legacy" && (
          <IqujiBadge tone="neutral">{t("servers.discoveryLegacy")}</IqujiBadge>
        )}
        {conflict && <IqujiBadge tone="warning">{t("servers.discoveryStateConflict")}</IqujiBadge>}
      </div>
      <p className="ops-deployment-row__meta">
        {[
          candidate.projectName,
          t("servers.discoveryServiceCount", { count: services.length }),
          domains.filter((domain) => domain !== name).join(", "),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {candidate.routeStatus === "gateway_required" && (
        <p className="ops-deployment-row__note">{t("servers.discoveryGateway")}</p>
      )}
      {pending.length > 0 && (
        <p className="ops-deployment-row__note">
          {t("servers.discoveryMissing")} · {pending.join(", ")}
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
        {candidate.importState === "legacy" && (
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
        <details className="ops-deployment-details">
          <summary>
            <IqujiIcon decorative name="chevron-right" size={13} />
            {t("servers.discoveryDetails")}
          </summary>
          <dl>
            <dt>{t("servers.discoveryId")}</dt>
            <dd>
              <code>{candidate.applicationId}</code>
            </dd>
            {services.length > 0 && (
              <>
                <dt>{t("servers.discoveryServices")}</dt>
                <dd>
                  {services.map((s) => (
                    <div key={s.serviceName}>{s.serviceName}</div>
                  ))}
                </dd>
              </>
            )}
            {volumes.length > 0 && (
              <>
                <dt>{t("servers.discoveryVolumes")}</dt>
                <dd>
                  {volumes.map((v) => (
                    <div key={v}>{v}</div>
                  ))}
                </dd>
              </>
            )}
            {domains.length > 0 && (
              <>
                <dt>{t("servers.discoveryDomains")}</dt>
                <dd>{domains.join(", ")}</dd>
              </>
            )}
            {candidate.localRevision && (
              <>
                <dt>{t("servers.discoveryLocalRevision")}</dt>
                <dd>
                  <code>{candidate.localRevision}</code>
                </dd>
              </>
            )}
            {candidate.revision && (
              <>
                <dt>{t("servers.discoveryRevision")}</dt>
                <dd>
                  <code>{candidate.revision}</code>
                </dd>
              </>
            )}
          </dl>
        </details>
      </div>
    </li>
  );
}
