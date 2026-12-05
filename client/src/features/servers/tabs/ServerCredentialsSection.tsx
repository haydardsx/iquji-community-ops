import {
  IqujiAlert,
  IqujiBadge,
  IqujiButton,
  IqujiCheckbox,
  IqujiDialog,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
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
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SurfacePanel } from "@/shared/ui/surface-panel";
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

  const goToSecrets = () => {
    void navigate({ to: workspacePages.secrets.path });
  };

  return (
    <>
      <SurfacePanel
        actions={
          <IqujiButton
            compact
            onClick={() => {
              setSelection(server.secretAssetIds ?? []);
              setOpen(true);
            }}
            variant="ghost"
          >
            {t("servers.manageBindings")}
            <IqujiIcon decorative name="arrow-right" size={14} />
          </IqujiButton>
        }
        title={t("servers.credentialsSectionTitle")}
      >
        {secrets.length ? (
          <div className="ops-credential-list">
            {secrets.map((secret) => (
              <div className="ops-credential-card" key={secret.id}>
                <div className="ops-credential-card__info">
                  <div className="ops-credential-card__icon">
                    <IqujiIcon decorative name="key-round" size={16} />
                  </div>
                  <div className="ops-credential-card__names">
                    <span className="ops-credential-card__name">{secret.name}</span>
                    <span className="ops-credential-card__fingerprint">
                      {secret.fingerprint ?? secret.maskedSummary ?? t("servers.noFingerprint")}
                    </span>
                  </div>
                </div>
                <div className="ops-service-row__action">
                  <IqujiBadge tone={materialTone(secret.materialStatus)}>
                    {materialLabel(secret.materialStatus, t)}
                  </IqujiBadge>
                  <IqujiButton compact onClick={goToSecrets} variant="ghost">
                    {t("servers.viewCredential")}
                  </IqujiButton>
                </div>
              </div>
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
      </SurfacePanel>

      <IqujiDialog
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
      </IqujiDialog>
    </>
  );
}
