import { certificateAccountEmailRequired } from "@/contracts/certificate-accounts";
import type { OpsMessageKey } from "@/shared/i18n";

export function certificateAccountEmail(
  account: { config: Record<string, unknown> },
  t: (key: OpsMessageKey) => string,
) {
  return (
    String(account.config.email ?? "").trim() ||
    t(
      certificateAccountEmailRequired(account.config)
        ? "certificateSidebar.emailMissing"
        : "certificateAccount.noContactEmail",
    )
  );
}

export function certificateAccountProvider(
  instance: { config: Record<string, unknown> },
  t: (key: OpsMessageKey) => string,
) {
  const provider = String(
    instance.config.provider ?? (instance.config.directoryUrl ? "custom" : "letsencrypt"),
  );
  const names: Record<string, string> = {
    letsencrypt: "Let's Encrypt",
    "letsencrypt-staging": t("plugins.certificateStaging"),
    zerossl: "ZeroSSL",
    buypass: t("plugins.certificateBuypass"),
    custom: t("plugins.certificateCustom"),
  };
  return names[provider] ?? provider;
}

/** 列表保留完整账户名称，第二行只显示真实邮箱或必要的签发机构。 */
export function certificateAccountSecondary(
  account: { name: string; config: Record<string, unknown> },
  t: (key: OpsMessageKey) => string,
) {
  const email = String(account.config.email ?? "").trim();
  if (email) return email;
  const provider = certificateAccountProvider(account, t);
  return account.name === provider || account.name.startsWith(`${provider} ·`) ? "" : provider;
}
