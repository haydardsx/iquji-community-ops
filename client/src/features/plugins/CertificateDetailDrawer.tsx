import { IqujiBadge, IqujiButton, IqujiDialog } from "@iquji-community/web-component";
import type { ReactNode } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import type { Certificate, Domain, Server } from "@/contracts/types";
import { certificateStatusLabel, certificateStatusTone } from "@/features/domains/domain-model";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { CopyButton } from "@/shared/ui/copy-button";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { CertificateServerLabel } from "./CertificateServerLabel";
import "./certificate-detail.css";

export type CertificatePendingAction = {
  action: "issue" | "delete" | "release" | "bind" | "unbind";
  certificate: Certificate;
  domain?: Domain;
};

/** 证书详情使用标准对话框，以属性行和独立分区展示绑定及签发操作。 */
export function CertificateDetailDrawer({
  certificate,
  owner,
  linkedDomains,
  boundElsewhere,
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
  boundElsewhere?: boolean;
  gatewayServerIds: string[];
  allServers: Server[];
  domainsPending: boolean;
  domainsError: unknown;
  gatewayError: unknown;
  issuerLabel: string;
  ownerLabel: ReactNode;
  renewalLabel: string;
  onClose: () => void;
  onEdit: (certificate: Certificate) => void;
  onAction: (next: CertificatePendingAction) => void;
}) {
  const { t, locale } = useI18n();
  const bindingBlocked =
    domainsPending ||
    Boolean(domainsError) ||
    boundElsewhere ||
    linkedDomains.some((domain) => domain.certificateId === certificate?.id);

  return (
    <IqujiDialog
      open={Boolean(certificate)}
      title={
        <span className="ops-certificate-detail__title">
          <span>{certificate?.name ?? t("certificateWorkspace.title")}</span>
          {certificate ? (
            <IqujiBadge tone={certificateStatusTone(certificate)}>
              {certificateStatusLabel(certificate, t)}
            </IqujiBadge>
          ) : null}
        </span>
      }
      size="md"
      className="ops-certificate-detail"
      closeLabel={t("common.close")}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      actions={
        certificate ? (
          <>
            <IqujiButton
              variant="danger"
              className="ops-certificate-detail__delete"
              disabled={bindingBlocked}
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
              data-ops-guide-action="plugin.iquops-cert.request"
              data-ops-plugin-action="request"
              data-ops-guide-instance={owner?.id}
              data-ops-guide-certificate={certificate.id}
              disabled={
                Boolean(certificate.signingReleasedAt) ||
                !owner ||
                owner.requiresReauthorization ||
                owner.status !== "running" ||
                !owner.permissions.includes("certificate-request")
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
        <div className="ops-certificate-detail__toolbar">
          <OperationHistoryButton scope={{ certificateId: certificate.id }} />
        </div>
      ) : null}
      {certificate ? (
        <div className="ops-certificate-detail__content" data-ops-guide-object={certificate.id}>
          <dl className="ops-certificate-detail__facts">
            <dt>{t("certificateWorkspace.issuer")}</dt>
            <dd>{issuerLabel}</dd>
            <dt>{t("certificateWorkspace.owner")}</dt>
            <dd>{ownerLabel}</dd>
            <dt>{t("certificateWorkspace.validity")}</dt>
            <dd className="ops-certificate-detail__date">
              {certificate.expiresAt ? new Date(certificate.expiresAt).toLocaleString(locale) : "—"}
            </dd>
            <dt>{t("certificateWorkspace.renewal")}</dt>
            <dd>{renewalLabel}</dd>
            <dt>{t("certificateWorkspace.lastVerified")}</dt>
            <dd className="ops-certificate-detail__date">
              {certificate.lastVerifiedAt
                ? new Date(certificate.lastVerifiedAt).toLocaleString(locale)
                : "—"}
            </dd>
            <dt>{t("certificateWorkspace.fingerprint")}</dt>
            <dd className="ops-certificate-fingerprint">
              <code>{certificate.fingerprint || "—"}</code>
              {certificate.fingerprint ? (
                <CopyButton
                  value={certificate.fingerprint}
                  label={t("certificateWorkspace.fingerprint")}
                />
              ) : null}
            </dd>
          </dl>
          <hr className="ops-certificate-detail__separator" />
          <section className="ops-certificate-detail__section">
            <h3>{t("certificateWorkspace.bindings")}</h3>
            {boundElsewhere ? (
              <p className="ops-muted">{t("certificateWorkspace.otherBindings")}</p>
            ) : null}
            {linkedDomains.length ? (
              linkedDomains.map((domain) => (
                <div
                  className="ops-certificate-detail__binding"
                  key={domain.id}
                  data-ops-guide-domain={domain.id}
                  data-ops-guide-current-certificate={domain.certificateId ?? ""}
                >
                  <span className="ops-certificate-detail__domain" title={domain.name}>
                    {domain.name}
                  </span>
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
          <hr className="ops-certificate-detail__separator" />
          <section className="ops-certificate-detail__section">
            <h3>{t("certificateWorkspace.gateways")}</h3>
            {gatewayError ? (
              <RequestErrorNotice
                title={t("common.opFailed")}
                message={errorMessage(gatewayError, t)}
              />
            ) : (
              gatewayServerIds.map((id) => (
                <div className="ops-certificate-detail__binding" key={id}>
                  <CertificateServerLabel servers={allServers} id={id} />
                  <IqujiBadge tone="neutral">HTTP-01</IqujiBadge>
                </div>
              ))
            )}
          </section>
          {owner ? (
            <>
              <hr className="ops-certificate-detail__separator" />
              <section className="ops-certificate-detail__section ops-certificate-detail__release">
                <IqujiButton
                  variant="secondary"
                  data-ops-guide-action="plugin.iquops-cert.release"
                  data-ops-plugin-action="release"
                  data-ops-guide-instance={owner.id}
                  data-ops-guide-certificate={certificate.id}
                  disabled={!owner.permissions.includes("certificate-release") || bindingBlocked}
                  onClick={() => onAction({ action: "release", certificate })}
                >
                  {t("certificateWorkspace.release")}
                </IqujiButton>
                <p className="ops-muted">{t("certificateWorkspace.releaseDescription")}</p>
              </section>
            </>
          ) : null}
        </div>
      ) : null}
    </IqujiDialog>
  );
}
