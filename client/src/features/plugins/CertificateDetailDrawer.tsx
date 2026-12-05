import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import type { PluginInstance } from "@/contracts/plugins";
import type { Certificate, Domain, Server } from "@/contracts/types";
import { certificateStatusLabel, certificateStatusTone } from "@/features/domains/domain-model";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";

export type CertificatePendingAction = {
  action: "issue" | "delete" | "release" | "bind" | "unbind";
  certificate: Certificate;
  domain?: Domain;
};

/** 证书工作区详情抽屉：展示证书指纹、签发者、绑定域名、关联网关及签发/释放操作。 */
export function CertificateDetailDrawer({
  certificate,
  owner,
  linkedDomains,
  gatewayServerIds,
  allServers,
  domainsPending,
  domainsError,
  gatewayError,
  issuerLabel,
  ownerLabel,
  renewalLabel,
  onClose,
  onEdit,
  onAction,
}: {
  certificate?: Certificate;
  owner?: PluginInstance;
  linkedDomains: Domain[];
  gatewayServerIds: string[];
  allServers: Server[];
  domainsPending: boolean;
  domainsError: unknown;
  gatewayError: unknown;
  issuerLabel: string;
  ownerLabel: string;
  renewalLabel: string;
  onClose: () => void;
  onEdit: (certificate: Certificate) => void;
  onAction: (next: CertificatePendingAction) => void;
}) {
  const { t, locale } = useI18n();

  return (
    <InspectorDrawer
      open={Boolean(certificate)}
      title={certificate?.name ?? t("certificateWorkspace.title")}
      size="lg"
      onClose={onClose}
      headerMeta={
        certificate ? (
          <IqujiBadge tone={certificateStatusTone(certificate)}>
            {certificateStatusLabel(certificate, t)}
          </IqujiBadge>
        ) : null
      }
      headerToolbar={
        certificate ? <OperationHistoryButton scope={{ certificateId: certificate.id }} /> : null
      }
      footer={
        certificate ? (
          <>
            <IqujiButton
              variant="danger"
              disabled={linkedDomains.some((domain) => domain.certificateId === certificate.id)}
              onClick={() => onAction({ action: "delete", certificate })}
            >
              {t("common.delete")}
            </IqujiButton>
            <IqujiButton
              variant="secondary"
              disabled={domainsPending || Boolean(domainsError)}
              onClick={() => onEdit(certificate)}
            >
              {t("common.edit")}
            </IqujiButton>
            <IqujiButton
              data-ops-guide-action={owner ? "plugin.iquops-cert.request" : "certificate.request"}
              data-ops-plugin-action={owner ? "request" : undefined}
              data-ops-guide-instance={owner?.id}
              data-ops-guide-certificate={certificate.id}
              disabled={
                Boolean(certificate.signingReleasedAt) ||
                Boolean(
                  certificate.signingPluginInstanceId &&
                    (!owner ||
                      owner.status !== "running" ||
                      !owner.permissions.includes("certificate-request")),
                )
              }
              onClick={() => onAction({ action: "issue", certificate })}
            >
              {t(certificate.status === "valid" ? "domains.reissue" : "domains.issue")}
            </IqujiButton>
          </>
        ) : null
      }
    >
      {certificate ? (
        <div className="ops-stack" data-ops-guide-object={certificate.id}>
          <dl className="ops-plugin-facts">
            <dt>{t("certificateWorkspace.issuer")}</dt>
            <dd>{issuerLabel}</dd>
            <dt>{t("certificateWorkspace.owner")}</dt>
            <dd>{ownerLabel}</dd>
            <dt>{t("certificateWorkspace.validity")}</dt>
            <dd>
              {certificate.expiresAt ? new Date(certificate.expiresAt).toLocaleString(locale) : "—"}
            </dd>
            <dt>{t("certificateWorkspace.renewal")}</dt>
            <dd>{renewalLabel}</dd>
            <dt>{t("certificateWorkspace.lastVerified")}</dt>
            <dd>
              {certificate.lastVerifiedAt
                ? new Date(certificate.lastVerifiedAt).toLocaleString(locale)
                : "—"}
            </dd>
            <dt>{t("certificateWorkspace.fingerprint")}</dt>
            <dd>
              <code>{certificate.fingerprint || "—"}</code>
            </dd>
          </dl>
          <section className="ops-plugin-detail-section">
            <h3>{t("certificateWorkspace.bindings")}</h3>
            {linkedDomains.length ? (
              linkedDomains.map((domain) => (
                <div
                  className="ops-certificate-binding"
                  key={domain.id}
                  data-ops-guide-domain={domain.id}
                  data-ops-guide-current-certificate={domain.certificateId ?? ""}
                >
                  <span>{domain.name}</span>
                  {domain.certificateId && domain.certificateId !== certificate.id ? (
                    <span className="ops-muted">{t("certificateWorkspace.boundElsewhere")}</span>
                  ) : null}
                  <IqujiButton
                    compact
                    variant="secondary"
                    data-ops-guide-action={
                      domain.certificateId === certificate.id
                        ? "certificate.unbind"
                        : "certificate.bind"
                    }
                    data-ops-guide-certificate={certificate.id}
                    data-ops-guide-domain={domain.id}
                    disabled={
                      domain.certificateId !== certificate.id &&
                      (Boolean(certificate.signingReleasedAt) || certificate.status !== "valid")
                    }
                    onClick={() =>
                      onAction({
                        action: domain.certificateId === certificate.id ? "unbind" : "bind",
                        certificate,
                        domain,
                      })
                    }
                  >
                    {t(
                      domain.certificateId === certificate.id
                        ? "certificateWorkspace.unbind"
                        : domain.certificateId
                          ? "certificateWorkspace.replaceBinding"
                          : "certificateWorkspace.bind",
                    )}
                  </IqujiButton>
                </div>
              ))
            ) : (
              <p className="ops-muted">{t("certificateWorkspace.noBindings")}</p>
            )}
          </section>
          <section className="ops-plugin-detail-section">
            <h3>{t("certificateWorkspace.gateways")}</h3>
            {gatewayError ? (
              <RequestErrorNotice
                title={t("common.opFailed")}
                message={errorMessage(gatewayError, t)}
              />
            ) : (
              gatewayServerIds.map((id) => (
                <div className="ops-certificate-binding" key={id}>
                  <span>{allServers.find((server) => server.id === id)?.name ?? id}</span>
                  <IqujiBadge tone="neutral">HTTP-01</IqujiBadge>
                </div>
              ))
            )}
          </section>
          {owner ? (
            <section className="ops-plugin-detail-section">
              <IqujiButton
                variant="secondary"
                data-ops-guide-action="plugin.iquops-cert.release"
                data-ops-plugin-action="release"
                data-ops-guide-instance={owner.id}
                data-ops-guide-certificate={certificate.id}
                disabled={
                  !owner.permissions.includes("certificate-release") ||
                  linkedDomains.some((domain) => domain.certificateId === certificate.id)
                }
                onClick={() => onAction({ action: "release", certificate })}
              >
                {t("certificateWorkspace.release")}
              </IqujiButton>
              <p className="ops-muted">{t("certificateWorkspace.releaseDescription")}</p>
            </section>
          ) : null}
        </div>
      ) : null}
    </InspectorDrawer>
  );
}
