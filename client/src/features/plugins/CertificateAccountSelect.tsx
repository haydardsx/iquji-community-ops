import { IqujiField, IqujiSelect } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { certificateAccountProvider } from "./certificate-account-display";
import { certificateAccountsQueryKey, fetchCertificateAccounts } from "./certificate-accounts-api";

/** 安装仅选择已有账户；已部署内联配置保留可读快照，不触发隐式迁移。 */
export function CertificateAccountSelect({
  config,
  onConfig,
  onBindings,
  legacyConfig,
  legacyBindings,
  disabled,
}: {
  config: string;
  onConfig: (value: string) => void;
  onBindings: (value: string) => void;
  legacyConfig?: Record<string, unknown>;
  legacyBindings?: unknown;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: certificateAccountsQueryKey,
    queryFn: fetchCertificateAccounts,
  });
  const value = JSON.parse(config) as Record<string, unknown>;
  const selected = String(value.certificateAccountId ?? "");
  const legacy = legacyConfig && !legacyConfig.certificateAccountId;
  const account = query.data?.items.find((item) => item.id === selected);
  const options = [
    ...(legacy ? [{ value: "legacy", label: t("certificateAccount.legacy") }] : []),
    ...(selected && !account
      ? [{ value: selected, label: t("certificateAccount.unavailable") }]
      : []),
    ...(query.data?.items ?? []).map((item) => ({
      value: item.id,
      label: `${item.name} · ${certificateAccountProvider(item, t)}`,
    })),
  ];
  return (
    <div className="ops-form-stack">
      <IqujiField label={t("certificateAccount.select")}>
        <IqujiSelect
          value={selected || (legacy ? "legacy" : null)}
          options={options}
          disabled={disabled || query.isPending || Boolean(query.error)}
          placeholder={t("certificateAccount.selectPlaceholder")}
          data-ops-guide-field="plugin.certificate.accountId"
          onValueChange={(id) => {
            if (id === "legacy") {
              onConfig(JSON.stringify(legacyConfig));
              onBindings(JSON.stringify(legacyBindings ?? []));
              return;
            }
            const next = query.data?.items.find((item) => item.id === id);
            if (next) {
              onConfig(JSON.stringify({ ...next.config, certificateAccountId: next.id }));
              onBindings(JSON.stringify(next.hostBindings));
            }
          }}
        />
      </IqujiField>
      {query.isPending ? (
        <SectionSkeleton label={t("common.loading")} rows={1} />
      ) : query.error ? (
        <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(query.error, t)} />
      ) : null}
      {String(account?.config.email ?? "").trim() ? (
        <p className="ops-muted">{String(account?.config.email)}</p>
      ) : null}
      {!query.isPending && !query.error && !options.length ? (
        <p className="ops-muted">{t("certificateAccount.createFirst")}</p>
      ) : null}
    </div>
  );
}
