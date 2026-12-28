import type { CertificateAccount } from "@/contracts/certificate-accounts";
import { useI18n } from "@/shared/i18n";
import { certificateAccountEmail, certificateAccountProvider } from "./certificate-account-display";

/** 两行分别展示账户身份和 ACME 配置。EAB 只显示启用状态。 */
export function CertificateAccountDetails({ account }: { account: CertificateAccount }) {
  const { t } = useI18n();
  const terms = account.config.termsAccepted === true;
  const eab = account.config.eabEnabled === true;
  return (
    <section
      className="ops-certificate-account-details"
      aria-label={t("certificateSidebar.accountDetails")}
    >
      <dl className="ops-certificate-account-summary">
        <div>
          <dt>{t("certificateWorkspace.issuer")}</dt>
          <dd>{certificateAccountProvider(account, t) || "—"}</dd>
        </div>
        <div>
          <dt>{t("plugins.certificateEmail")}</dt>
          <dd>{certificateAccountEmail(account, t)}</dd>
        </div>
      </dl>
      <dl className="ops-certificate-account-technical">
        <div>
          <dt>{t("certificateSidebar.authorityDirectory")}</dt>
          <dd>{String(account.config.directoryUrl || t("certificateSidebar.defaultDirectory"))}</dd>
        </div>
        <div>
          <dt>{t("certificateSidebar.terms")}</dt>
          <dd className="ops-certificate-account-state" data-tone={terms ? "success" : "warning"}>
            {t(terms ? "certificateSidebar.accepted" : "certificateSidebar.notAccepted")}
          </dd>
        </div>
        <div>
          <dt>EAB</dt>
          <dd className="ops-certificate-account-state" data-tone={eab ? "success" : "neutral"}>
            {t(eab ? "certificateWorkspace.configured" : "certificateSidebar.eabDisabled")}
          </dd>
        </div>
      </dl>
    </section>
  );
}
