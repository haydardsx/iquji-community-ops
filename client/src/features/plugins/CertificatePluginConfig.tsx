import { IqujiCheckbox, IqujiField, IqujiInput, IqujiSelect } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { certificateAccountEmailRequired } from "@/contracts/certificate-accounts";
import { fetchSecretAssets, SECRET_ASSETS_QUERY_KEY } from "@/features/secrets/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";

type Binding = { name: string; secretRef?: string };
type Props = {
  config: string;
  hostBindings: string;
  onConfig: (value: string) => void;
  onHostBindings: (value: string) => void;
};

export function CertificatePluginConfig({ config, hostBindings, onConfig, onHostBindings }: Props) {
  const { t } = useI18n();
  const secrets = useQuery({ queryKey: SECRET_ASSETS_QUERY_KEY, queryFn: fetchSecretAssets });
  const value = JSON.parse(config) as Record<string, unknown>;
  const bindings = JSON.parse(hostBindings) as Binding[];
  const provider = String(value.provider ?? (value.directoryUrl ? "custom" : "letsencrypt"));
  const eab = value.eabEnabled === true;
  const emailRequired = certificateAccountEmailRequired(value);
  const secretOptions = (secrets.data?.items ?? [])
    .filter((asset) => asset.secretRef)
    .map((asset) => ({ label: asset.name, value: asset.secretRef ?? "" }));
  const optionsFor = (name: string) => {
    const selected = bindings.find((item) => item.name === name)?.secretRef;
    return selected && !secretOptions.some((item) => item.value === selected)
      ? [{ label: t("certificateWorkspace.boundSecret"), value: selected }, ...secretOptions]
      : secretOptions;
  };
  const update = (patch: Record<string, unknown>) =>
    onConfig(JSON.stringify({ ...value, ...patch }, null, 2));
  const bind = (name: string, secretRef: string) =>
    onHostBindings(
      JSON.stringify(
        [
          ...bindings.filter((item) => item.name !== name),
          ...(secretRef ? [{ name, secretRef }] : []),
        ],
        null,
        2,
      ),
    );
  return (
    <div className="ops-form-grid" data-ops-guide-field="plugin.config">
      <IqujiField label={t("plugins.certificateProvider")}>
        <IqujiSelect
          data-ops-guide-field="plugin.certificate.provider"
          value={provider}
          options={[
            { value: "letsencrypt", label: "Let's Encrypt" },
            { value: "zerossl", label: "ZeroSSL" },
            { value: "custom", label: t("plugins.certificateCustom") },
          ]}
          onValueChange={(next) =>
            update({
              provider: next ?? "letsencrypt",
              directoryUrl: "",
              eabEnabled: next === "zerossl" || eab,
            })
          }
        />
      </IqujiField>
      <IqujiField
        label={t(emailRequired ? "plugins.certificateEmail" : "certificateAccount.emailOptional")}
        required={emailRequired}
        description={!emailRequired ? t("certificateAccount.emailOptionalHint") : undefined}
      >
        <IqujiInput
          data-ops-guide-field="plugin.certificate.email"
          value={String(value.email ?? "")}
          onChange={(event) => update({ email: event.target.value })}
        />
      </IqujiField>
      {provider === "custom" ? (
        <IqujiField className="ops-col-span-2" label={t("plugins.certificateDirectory")}>
          <IqujiInput
            data-ops-guide-field="plugin.certificate.directoryUrl"
            value={String(value.directoryUrl ?? "")}
            onChange={(event) => update({ directoryUrl: event.target.value })}
          />
        </IqujiField>
      ) : null}
      <IqujiCheckbox
        className="ops-col-span-2"
        label={t("plugins.certificateTerms")}
        data-ops-guide-field="plugin.certificate.termsAccepted"
        checked={value.termsAccepted === true}
        onChange={(event) => update({ termsAccepted: event.target.checked })}
      />
      <IqujiCheckbox
        className="ops-col-span-2"
        label={t("plugins.certificateEab")}
        data-ops-guide-field="plugin.certificate.eabEnabled"
        checked={eab}
        disabled={provider === "zerossl"}
        onChange={(event) => update({ eabEnabled: event.target.checked })}
      />
      {eab ? (
        <>
          <p className="ops-muted ops-col-span-2">{t("certificateWorkspace.secretHint")}</p>
          {secrets.error ? (
            <div className="ops-col-span-2">
              <RequestErrorNotice
                title={t("common.opFailed")}
                message={errorMessage(secrets.error, t)}
              />
            </div>
          ) : !secrets.isPending && secretOptions.length === 0 ? (
            <p className="ops-muted ops-col-span-2">{t("certificateWorkspace.noSecrets")}</p>
          ) : null}
          {(["eab-kid", "eab-hmac-key"] as const).map((name) => (
            <IqujiField
              key={name}
              label={t(
                name === "eab-kid" ? "plugins.certificateEabKid" : "plugins.certificateEabKey",
              )}
            >
              <IqujiSelect
                data-ops-guide-field={`plugin.certificate.${name}`}
                value={bindings.find((item) => item.name === name)?.secretRef || null}
                placeholder={t("certificateWorkspace.selectSecret")}
                disabled={secrets.isPending || Boolean(secrets.error)}
                options={optionsFor(name)}
                onValueChange={(value) => bind(name, value ?? "")}
              />
            </IqujiField>
          ))}
        </>
      ) : null}
    </div>
  );
}
