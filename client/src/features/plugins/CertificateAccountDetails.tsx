import { IqujiIcon } from "@iquji-community/web-icons";
import type { ReactNode } from "react";
import { useI18n } from "@/shared/i18n";
import { certificateAccountEmail, certificateAccountProvider } from "./certificate-account-display";
import "./certificate-account-details.css";

/** 账户日常信息保持紧凑，协议与授权信息统一放入可展开的技术详情。 */
export function CertificateAccountDetails({
  account,
  title,
  technicalFields = [],
}: {
  account: { config: Record<string, unknown> };
  title: string;
  technicalFields?: [string, ReactNode][];
}) {
  const { t } = useI18n();
  const provider = certificateAccountProvider(account, t);
  const email = String(account.config.email ?? "").trim();
  const summary = [
    ...(provider === title ? [] : [[t("certificateWorkspace.issuer"), provider]]),
    ...(email ? [[t("plugins.certificateEmail"), email]] : []),
  ];
  const technical = [
    ...(!email ? [[t("plugins.certificateEmail"), certificateAccountEmail(account, t)]] : []),
    [
      t("certificateSidebar.authorityDirectory"),
      String(account.config.directoryUrl || t("certificateSidebar.defaultDirectory")),
    ],
    [
      t("certificateSidebar.terms"),
      t(
        account.config.termsAccepted === true
          ? "certificateSidebar.accepted"
          : "certificateSidebar.notAccepted",
      ),
    ],
    [
      "EAB",
      t(
        account.config.eabEnabled === true
          ? "certificateWorkspace.configured"
          : "certificateSidebar.eabDisabled",
      ),
    ],
    ...technicalFields,
  ];
  return (
    <div className="ops-certificate-account-details">
      {summary.length ? (
        <dl
          className="ops-certificate-account-summary"
          aria-label={t("certificateSidebar.accountDetails")}
        >
          {summary.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <details className="ops-certificate-account-technical">
        <summary>
          <IqujiIcon decorative name="chevron-right" size={14} />
          {t("certificateAccount.technicalDetails")}
        </summary>
        <dl>
          {technical.map(([label, value]) => (
            <div key={String(label)}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
