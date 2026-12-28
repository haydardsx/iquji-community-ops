import {
  IqujiAlert,
  IqujiBadge,
  IqujiButton,
  IqujiCheckbox,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { workspacePages } from "@/contracts/pages";
import type { SecretAsset, Server } from "@/contracts/types";
import {
  bindSecretToServer,
  fetchSecretAssets,
  SECRET_ASSETS_QUERY_KEY,
} from "@/features/secrets/api";
import { bindableSshAssets, materialLabel, materialTone } from "@/features/secrets/secrets-model";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "./ServerOverviewTab.css";

/**
 * 服务器选择已有通用密钥；材料的新建与轮换统一在密钥资产页完成。
 */
export function ServerCredentialsSection({
  server,
  secrets,
  onChanged,
}: {
  server: Server;
  secrets: SecretAsset[];
  onChanged: () => void;
}) {
  const notify = useIqujiNotification();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const assets = useQuery({ queryKey: SECRET_ASSETS_QUERY_KEY, queryFn: fetchSecretAssets });
  const bindable = bindableSshAssets(assets.data?.items ?? [], server.secretAssetIds);
  const mutation = useMutation({
    mutationFn: (ids: string[]) => bindSecretToServer({ serverId: server.id, secretAssetIds: ids }),
    onSuccess: () => {
      setOpen(false);
      onChanged();
      notify.open({
        title: t("servers.credentialsUpdated"),
        description: t("servers.probeToVerify"),
        tone: "success",
      });
    },
    onError: (error) =>
      notify.open({
        title: t("servers.credentialsBindFailed"),
        description: errorMessage(error),
        tone: "danger",
        duration: 0,
      }),
  });

  const goToSecrets = (assetId?: string) => {
    void navigate({ to: workspacePages.secrets.path, search: { assetId } });
  };

  return (
    <>
      <section className="ops-server-keys" aria-label={t("servers.credentialsSectionTitle")}>
        <div className="ops-server-keys__heading">
          <h2>
            <span aria-hidden="true">02</span>
            {t("servers.credentialsSectionTitle")}
          </h2>
          <IqujiButton
            compact
            iconStart={<IqujiIcon decorative name="key-round" size={14} />}
            onClick={() => {
              setSelection(server.secretAssetIds ?? []);
              setOpen(true);
            }}
            variant="secondary"
          >
            {t("servers.manageBindings")}
          </IqujiButton>
        </div>
        {secrets.length ? (
          <div className="ops-server-keys__list">
            {secrets.map((secret) => (
              <article className="ops-server-key" key={secret.id}>
                <div className="ops-server-key__info">
                  <div className="ops-server-key__icon">
                    <IqujiIcon decorative name="key-round" size={19} strokeWidth={1.6} />
                  </div>
                  <div className="ops-server-key__text">
                    <strong>{secret.name}</strong>
                    <code>
                      {secret.fingerprint ?? secret.maskedSummary ?? t("servers.noFingerprint")}
                    </code>
                  </div>
                </div>
                <div className="ops-server-key__actions">
                  <IqujiBadge
                    className="ops-server-pill"
                    tone={materialTone(secret.materialStatus)}
                  >
                    {materialLabel(secret.materialStatus, t)}
                  </IqujiBadge>
                  <IqujiButton compact onClick={() => goToSecrets(secret.id)} variant="secondary">
                    {t("servers.viewCredential")}
                  </IqujiButton>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="ops-workload-empty-card">
            <div className="ops-workload-empty-icon">
              <IqujiIcon decorative name="key-round" size={18} />
            </div>
            <p className="ops-workload-empty-text">{t("servers.noCredentialsBound")}</p>
            <div className="ops-cluster-actions">
              <IqujiButton
                compact
                onClick={() => {
                  setSelection(server.secretAssetIds ?? []);
                  setOpen(true);
                }}
                variant="secondary"
              >
                {t("servers.bindExistingCredential")}
              </IqujiButton>
            </div>
          </div>
        )}
      </section>

      <FormDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !mutation.isPending) setOpen(false);
        }}
        closeLabel={t("common.closeDrawer")}
        size="md"
        width="min(92vw, 560px)"
        title={t("servers.manageCredentialsTitle", { name: server.name })}
        description={t("servers.manageCredentialsDesc")}
        actions={
          <>
            <IqujiButton
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
              variant="secondary"
            >
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={mutation.isPending || assets.isPending || assets.isError}
              loading={mutation.isPending}
              onClick={() => mutation.mutate(selection)}
              variant="primary"
            >
              {t("servers.saveBinding")}
            </IqujiButton>
          </>
        }
      >
        <div className="ops-credential-picker">
          {assets.isError ? (
            <RequestErrorNotice
              title={t("servers.loadCredentialsFailed")}
              message={errorMessage(assets.error)}
            />
          ) : null}

          {bindable.length ? (
            <div className="iquji-settings-section__rows ops-credential-picker__list">
              {bindable.map((asset) => {
                const checked = selection.includes(asset.id);
                const itemDisabled =
                  mutation.isPending || (asset.materialStatus !== "available" && !checked);
                return (
                  <div
                    key={asset.id}
                    className="ops-credential-picker__item"
                    data-selected={checked || undefined}
                    data-disabled={itemDisabled || undefined}
                  >
                    <IqujiCheckbox
                      checked={checked}
                      description={
                        asset.fingerprint ?? asset.maskedSummary ?? t("servers.noFingerprint")
                      }
                      disabled={itemDisabled}
                      label={asset.name}
                      onChange={(event) => {
                        const nextChecked = event.currentTarget.checked;
                        setSelection((ids) =>
                          nextChecked ? [...ids, asset.id] : ids.filter((id) => id !== asset.id),
                        );
                      }}
                    />
                    <IqujiBadge tone={materialTone(asset.materialStatus)}>
                      {materialLabel(asset.materialStatus, t)}
                    </IqujiBadge>
                  </div>
                );
              })}
            </div>
          ) : !assets.isLoading ? (
            <IqujiAlert title={t("servers.noBindableKeys")} tone="info">
              <div className="ops-credential-picker__empty-body">
                <span>{t("servers.noKeysRecorded")}</span>
                <IqujiButton
                  compact
                  onClick={() => {
                    setOpen(false);
                    goToSecrets();
                  }}
                  variant="ghost"
                >
                  {t("servers.goToSecrets")}
                  <IqujiIcon decorative name="arrow-right" size={14} />
                </IqujiButton>
              </div>
            </IqujiAlert>
          ) : null}
        </div>
      </FormDialog>
    </>
  );
}
