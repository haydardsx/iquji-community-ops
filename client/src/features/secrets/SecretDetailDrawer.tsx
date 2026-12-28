import {
  IqujiBadge,
  IqujiButton,
  IqujiDrawer,
  IqujiField,
  IqujiInput,
  IqujiMultiSelect,
  IqujiTextarea,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { SecretAsset, Server } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { FieldHelp } from "@/shared/ui/field-help";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  fetchSecretTags,
  SECRET_ASSETS_QUERY_KEY,
  SECRET_TAGS_QUERY_KEY,
  updateSecretAsset,
} from "./api";
import { SecretCopySnippet } from "./components/SecretCopySnippet";
import {
  DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY,
  DEV_SECRET_PREVIEW_TAGS_QUERY_KEY,
  isDevSecretPreviewId,
  mergeDevSecretPreviewTags,
} from "./secret-detail-dev-preview";
import { linkedServers, materialLabel, materialTone, secretSupports } from "./secrets-model";

export interface SecretDetailDrawerProps {
  asset: SecretAsset | null;
  assets?: SecretAsset[];
  servers: Server[];
  onChanged: () => void;
  onOpenChange: (open: boolean) => void;
  onRequestDelete?: (asset: SecretAsset) => void;
  onOpenRotate?: (asset: SecretAsset) => void;
}

export function SecretDetailDrawer(props: SecretDetailDrawerProps) {
  return props.asset ? (
    <SecretDetailEditor key={props.asset.id} {...props} asset={props.asset} />
  ) : null;
}

function SecretDetailEditor({
  asset,
  servers,
  onChanged,
  onOpenChange,
}: SecretDetailDrawerProps & { asset: SecretAsset }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const notify = useOperationNotice();
  const notification = useIqujiNotification();
  // 同一密钥的后台刷新不覆盖正在编辑的元数据。
  const [original] = useState(asset);
  const [name, setName] = useState(asset.name);
  const [description, setDescription] = useState(asset.description ?? "");
  const [tagIds, setTagIds] = useState<string[]>(asset.tagIds ?? []);
  const [saving, setSaving] = useState(false);
  const [guideContainer, setGuideContainer] = useState<HTMLDivElement | null>(null);
  const tags = useQuery({
    queryKey:
      import.meta.env.DEV && isDevSecretPreviewId(asset.id)
        ? DEV_SECRET_PREVIEW_TAGS_QUERY_KEY
        : SECRET_TAGS_QUERY_KEY,
    queryFn: async () => {
      try {
        const result = await fetchSecretTags();
        return { ...result, items: mergeDevSecretPreviewTags(result.items) };
      } catch (error) {
        if (!import.meta.env.DEV) throw error;
        return { items: mergeDevSecretPreviewTags([]) };
      }
    },
  });
  useOperationError(tags.error, t("secrets.loadTagsFailed"));
  const metaDirty =
    name.trim() !== original.name ||
    description.trim() !== (original.description ?? "") ||
    JSON.stringify(tagIds) !== JSON.stringify(original.tagIds ?? []);
  const guard = useEntityEditorGuard({
    open: true,
    dirty: metaDirty,
    pending: saving,
    onClose: () => onOpenChange(false),
  });

  const saveAll = async () => {
    setSaving(true);
    try {
      const updated = await updateSecretAsset(asset.id, {
        name: name.trim(),
        description: description.trim(),
        tagIds,
      });
      notify(t("secrets.savedSuccess"));
      if (isDevSecretPreviewId(asset.id)) {
        queryClient.setQueryData<{ items: SecretAsset[] }>(
          DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY,
          (current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) => (item.id === updated.id ? updated : item)),
                }
              : current,
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["servers"] }),
        queryClient.invalidateQueries({ queryKey: ["secret-delete-preview", asset.id] }),
      ]);
      onChanged();
      onOpenChange(false);
    } catch (error) {
      notification.open({
        title: t("secrets.saveFailed"),
        description: errorMessage(error, t),
        tone: "danger",
        duration: 0,
      });
    } finally {
      setSaving(false);
    }
  };
  const boundServers = linkedServers(asset.id, servers);

  return (
    <>
      <IqujiDrawer
        bodyClassName="ops-secret-detail-body"
        className="ops-secret-detail-drawer"
        actions={
          <>
            <span className="ops-secret-detail__footer-hint">
              {t("secrets.lastModified")} {new Date(asset.updatedAt).toLocaleString(locale)}
            </span>
            <IqujiButton disabled={saving} onClick={guard.close} variant="secondary">
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={!metaDirty || !name.trim() || saving}
              loading={saving}
              onClick={() => void saveAll()}
            >
              {t("common.saveChanges")}
            </IqujiButton>
          </>
        }
        closeLabel={t("secrets.closeDrawer")}
        headerMeta={
          <IqujiBadge
            className="ops-secret-detail-status"
            tone={materialTone(asset.materialStatus)}
          >
            {materialLabel(asset.materialStatus, t)}
          </IqujiBadge>
        }
        onOpenChange={(open) => {
          if (!open) guard.close();
        }}
        open
        size="lg"
        title={
          <span className="ops-secret-detail__title-row">
            <span className="ops-secret-detail__title">{asset.name}</span>
            <span className="ops-secret-detail__type">
              {t(secretSupports(asset, "ssh_key") ? "secrets.typeSshKey" : "secrets.generic")}
            </span>
          </span>
        }
      >
        <div className="ops-secret-detail" data-ops-guide-object={asset.id} ref={setGuideContainer}>
          {guideContainer ? <ActionGuideCard container={guideContainer} /> : null}
          <section className="ops-form-section">
            <header className="ops-form-section__header ops-secret-detail__section-heading">
              <h3 className="ops-form-section__title">{t("secrets.basicInfo")}</h3>
              <span className="ops-secret-detail__section-meta">{t("secrets.credentialMeta")}</span>
            </header>
            <IqujiField label={t("common.name")} required>
              <IqujiInput
                disabled={saving}
                onChange={(event) => setName(event.currentTarget.value)}
                value={name}
              />
            </IqujiField>
            <IqujiMultiSelect
              emptyLabel={t("common.noOptions")}
              label={t("secrets.tags")}
              value={tagIds}
              onChange={setTagIds}
              disabled={saving || tags.isPending || Boolean(tags.error)}
              placeholder={t("secrets.chooseTags")}
              options={(tags.data?.items ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
            />
            <IqujiField label={t("secrets.remark")}>
              <IqujiTextarea
                disabled={saving}
                onChange={(event) => setDescription(event.currentTarget.value)}
                placeholder={t("secrets.remarkPlaceholder")}
                value={description}
                rows={3}
              />
            </IqujiField>
          </section>
          {secretSupports(asset, "ssh_key") ? (
            <section className="ops-form-section">
              <header className="ops-form-section__header ops-secret-detail__section-heading">
                <div className="ops-secret-detail__section-title-group">
                  <h3 className="ops-form-section__title">{t("secrets.usageTitle")}</h3>
                  <FieldHelp
                    label={t("secrets.boundServers")}
                    help={t("secrets.serverBindingHint")}
                  />
                </div>
              </header>
              <div className="ops-secret-usage-grid">
                {boundServers.length ? (
                  boundServers.map((server) => (
                    <div className="ops-secret-usage-card" key={server}>
                      <div className="ops-secret-usage-card__main">
                        <span className="ops-secret-usage-card__icon">
                          <IqujiIcon decorative name="server" size={16} />
                        </span>
                        <span className="ops-secret-usage-card__copy">
                          <span className="ops-secret-usage-card__label">
                            {t("secrets.boundServers")}
                          </span>
                          <span className="ops-secret-usage-card__name">{server}</span>
                        </span>
                      </div>
                      <span className="ops-secret-usage-card__badge">
                        {t("secrets.usageBound")}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="ops-secret-usage-empty">{t("secrets.unbound")}</p>
                )}
              </div>
            </section>
          ) : null}
          <details className="ops-secret-technical" open>
            <summary className="ops-secret-technical__summary">
              <span className="ops-secret-technical__title">
                <IqujiIcon decorative name="chevron-right" size={15} />
                {t("secrets.technicalDetails")}
              </span>
              <span className="ops-secret-detail__section-meta">
                {t("secrets.readOnlyMetadata")}
              </span>
            </summary>
            <div className="ops-secret-meta-grid">
              <div className="ops-secret-meta-item ops-secret-meta-item--wide">
                <span className="ops-secret-meta-item__label">{t("secrets.secretRef")}</span>
                <RecordSnippet
                  inline
                  alwaysCopy
                  label={t("secrets.secretRef")}
                  value={asset.secretRef}
                />
              </div>
              {(
                [
                  ["secrets.maskedSummary", asset.maskedSummary],
                  ["secrets.materialFingerprint", asset.fingerprint],
                ] as const
              ).map(([label, value]) => (
                <div className="ops-secret-meta-item" key={label}>
                  <span className="ops-secret-meta-item__label">{t(label)}</span>
                  <SecretCopySnippet label={t(label)} value={value ?? ""} />
                </div>
              ))}
              <div className="ops-secret-meta-item">
                <span className="ops-secret-meta-item__label">
                  {t("secrets.latestRotatedTime")}
                </span>
                <span className="ops-secret-meta-item__text">
                  {asset.rotatedAt
                    ? new Date(asset.rotatedAt).toLocaleString(locale)
                    : t("secrets.neverRotated")}
                </span>
              </div>
              <div className="ops-secret-meta-item">
                <span className="ops-secret-meta-item__label">{t("secrets.lastModified")}</span>
                <span className="ops-secret-meta-item__text">
                  {new Date(asset.updatedAt).toLocaleString(locale)}
                </span>
              </div>
            </div>
          </details>
        </div>
      </IqujiDrawer>
      {guard.confirmation}
    </>
  );
}
