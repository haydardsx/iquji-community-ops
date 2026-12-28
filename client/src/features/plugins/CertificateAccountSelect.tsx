import { IqujiField, IqujiSelect } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { certificateAccountProvider } from "./certificate-account-display";
import { certificateAccountsQueryKey, fetchCertificateAccounts } from "./certificate-accounts-api";

/** 签发实例只能使用已创建的签发账户。 */
export function CertificateAccountSelect({
  config,
  onSelect,
  disabled,
}: {
  config: string;
  onSelect: (config: string, bindings: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: certificateAccountsQueryKey,
    queryFn: fetchCertificateAccounts,
  });
  const value = JSON.parse(config) as Record<string, unknown>;
  const selected = String(value.certificateAccountId ?? "");
  const account = query.data?.items.find((item) => item.id === selected);
  const options = [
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
      <IqujiField label={t("certificateAccount.select")} required>
        <IqujiSelect
          value={selected || null}
          options={options}
          disabled={disabled || query.isPending || Boolean(query.error)}
          placeholder={t("certificateAccount.selectPlaceholder")}
          data-ops-guide-field="plugin.certificate.accountId"
          onValueChange={(id) => {
            const next = query.data?.items.find((item) => item.id === id);
            if (next) {
              onSelect(
                JSON.stringify({ certificateAccountId: next.id }),
                JSON.stringify(next.hostBindings),
              );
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
