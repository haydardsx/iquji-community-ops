import type { SecretAsset } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { type ConfigFormProps, FormSelect, FormText } from "./ApplicationFields";
import { applicationCredentialOptions, variableReferenceOptions } from "./ApplicationVariableTable";

export function RegistrySyncSection({
  form,
  disabled,
  secrets,
}: ConfigFormProps & { secrets: SecretAsset[] }) {
  const { t } = useI18n();
  return (
    <section className="ops-form-section">
      <div className="ops-form-section__header">
        <h3 className="ops-form-section__title">{t("projects.registrySync")}</h3>
        <p className="ops-form-section__description">{t("projects.registrySyncHint")}</p>
      </div>
      <FormSelect
        form={form}
        disabled={disabled}
        name="registry.mode"
        label={t("projects.registrySync")}
        options={[
          { value: "disabled", label: t("projects.registryOff") },
          { value: "enabled", label: t("projects.registryOn") },
        ]}
      />
      {form.watch("registry.mode") === "enabled" && (
        <>
          <FormText
            form={form}
            disabled={disabled}
            name="registry.repository"
            label={t("projects.registryRepository")}
            placeholder="registry.example.org/team/service"
            required
          />
          <div className="ops-form-grid">
            <FormText
              form={form}
              disabled={disabled}
              name="registry.username"
              label={t("projects.registryUsername")}
            />
            <FormSelect
              form={form}
              disabled={disabled}
              name="registry.secretRef"
              label={t("projects.registryCredential")}
              options={variableReferenceOptions(
                [
                  { value: "", label: t("projects.registryAnonymous") },
                  ...applicationCredentialOptions(secrets, "registry_secret"),
                ],
                form.watch("registry.secretRef"),
                t("projects.credentialUnavailable"),
              )}
            />
          </div>
        </>
      )}
    </section>
  );
}
