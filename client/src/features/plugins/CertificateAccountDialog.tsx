import { IqujiButton, IqujiField, IqujiInput } from "@iquji-community/web-component";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import {
  type CertificateAccount,
  certificateAccountEmailRequired,
} from "@/contracts/certificate-accounts";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FormDialog } from "@/shared/ui/form-dialog";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { CertificatePluginConfig } from "./CertificatePluginConfig";
import { certificateAccountsQueryKey, saveCertificateAccount } from "./certificate-accounts-api";
import "./certificate-forms.css";

const defaultConfig = {
  provider: "letsencrypt",
  email: "",
  termsAccepted: false,
  eabEnabled: false,
};

export function CertificateAccountDialog({
  account,
  onClose,
  onSaved,
}: {
  account?: CertificateAccount;
  onClose: () => void;
  onSaved?: (id?: string) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const operation = useConfirmedOperation();
  const initialConfig = JSON.stringify(account?.config ?? defaultConfig);
  const initialBindings = JSON.stringify(account?.hostBindings ?? []);
  const [name, setName] = useState(account?.name ?? "");
  const [config, setConfig] = useState(initialConfig);
  const [bindings, setBindings] = useState(initialBindings);
  const dirty =
    name !== (account?.name ?? "") || config !== initialConfig || bindings !== initialBindings;
  const guard = useEntityEditorGuard({ open: true, dirty, pending: operation.isPending, onClose });
  const save = async () => {
    const result = await operation.submit({
      action: "save_certificate_account",
      targetKind: "certificate_account",
      targetId: account?.id,
      label: t("certificateAccount.save"),
      create: (key) =>
        saveCertificateAccount(
          { name: name.trim(), config: JSON.parse(config), hostBindings: JSON.parse(bindings) },
          account?.id,
          key,
        ),
    });
    await client.invalidateQueries({ queryKey: certificateAccountsQueryKey });
    onSaved?.(result.targetId);
    onClose();
    return result;
  };
  useAutomationForm(
    "certificate.account",
    true,
    account?.id ?? "",
    { name, config, hostBindings: bindings },
    {
      name: setName,
      config: (value) => {
        if (!account?.inUse) {
          const parsed = z.record(z.unknown()).parse(JSON.parse(value));
          setConfig(JSON.stringify(parsed));
        }
      },
      hostBindings: (value) => {
        if (!account?.inUse) {
          const parsed = z
            .array(z.object({ name: z.string(), secretRef: z.string() }))
            .parse(JSON.parse(value));
          setBindings(JSON.stringify(parsed));
        }
      },
    },
    guard.close,
    save,
    { operationReceipt: true },
  );
  const parsed = JSON.parse(config) as Record<string, unknown>;
  const valid = Boolean(
    name.trim() &&
      (!certificateAccountEmailRequired(parsed) || String(parsed.email ?? "").trim()) &&
      parsed.termsAccepted &&
      (parsed.provider !== "custom" || parsed.directoryUrl),
  );
  return (
    <>
      <FormDialog
        className="ops-certificate-account-dialog"
        open
        title={t(account ? "certificateAccount.edit" : "certificateAccount.create")}
        description={t("certificateAccount.formHint")}
        layout="compact"
        width="min(92vw, 600px)"
        closeLabel={t("common.close")}
        mandatory={operation.isPending}
        onOpenChange={(open) => {
          if (!open) guard.close();
        }}
        actions={
          <div className="ops-dialog-actions">
            <IqujiButton variant="secondary" disabled={operation.isPending} onClick={guard.close}>
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={!valid || operation.isPending || (Boolean(account) && !dirty)}
              loading={operation.isPending}
              onClick={() => void save().catch(() => undefined)}
              data-ops-guide-action="certificate.account.save"
            >
              {t("common.save")}
            </IqujiButton>
          </div>
        }
      >
        <div
          className="ops-form-stack ops-certificate-account-editor"
          data-ops-guide-dialog
          data-ops-guide-account={account?.id}
        >
          <IqujiField label={t("certificateAccount.name")}>
            <IqujiInput
              value={name}
              maxLength={120}
              disabled={operation.isPending}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("certificateAccount.namePlaceholder")}
              data-ops-guide-field="name"
            />
          </IqujiField>
          {account?.inUse ? (
            <div className="ops-certificate-form-notice">
              <OpsIcon decorative name="circle-alert" size={14} />
              <p>{t("certificateAccount.inUseHint")}</p>
            </div>
          ) : null}
          <fieldset
            className="ops-plugin-instance-config"
            data-ops-guide-field="config"
            disabled={operation.isPending || account?.inUse}
          >
            <CertificatePluginConfig
              config={config}
              hostBindings={bindings}
              onConfig={setConfig}
              onHostBindings={setBindings}
            />
          </fieldset>
        </div>
      </FormDialog>
      {guard.confirmation}
    </>
  );
}
