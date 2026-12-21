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
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { SecretAsset, Server } from "@/contracts/types";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { FieldHelp } from "@/shared/ui/field-help";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  fetchSecretDeletePreview,
  fetchSecretTags,
  SECRET_ASSETS_QUERY_KEY,
  SECRET_TAGS_QUERY_KEY,
  updateSecretAsset,
} from "./api";
import { SecretCopySnippet } from "./components/SecretCopySnippet";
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
  const tags = useQuery({ queryKey: SECRET_TAGS_QUERY_KEY, queryFn: fetchSecretTags });
  const preview = useQuery({
    queryFn: () => fetchSecretDeletePreview(asset.id),
    queryKey: ["secret-delete-preview", asset.id],
  });
  useOperationError(preview.error, t("secrets.readImpactFailed"));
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
      await updateSecretAsset(asset.id, {
        name: name.trim(),
        description: description.trim(),
        tagIds,
      });
      notify(t("secrets.savedSuccess"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY }),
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
  const references = [
    { title: "secrets.sectionGitApps", items: preview.data?.usage.gitApplications ?? [] },
    { title: "secrets.sectionRegistryApps", items: preview.data?.usage.registryApplications ?? [] },
    {
      title: "secrets.applicationReferences",
      items: preview.data?.usage.applicationVariables ?? [],
    },
  ].filter((group) => group.items.length > 0);
  const boundServers = linkedServers(asset.id, servers);

  return (
    <>
      <IqujiDrawer
        className="ops-secret-detail-drawer"
        actions={
          <>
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
          <div className="ops-drawer-header-badges">
            <IqujiBadge tone="neutral">
              {t(secretSupports(asset, "ssh_key") ? "secrets.typeSshKey" : "secrets.generic")}
            </IqujiBadge>
            <IqujiBadge tone={materialTone(asset.materialStatus)}>
              {materialLabel(asset.materialStatus, t)}
            </IqujiBadge>
          </div>
        }
        onOpenChange={(open) => {
          if (!open) guard.close();
        }}
        open
        size="lg"
        title={asset.name}
      >
        <div className="ops-secret-detail" data-ops-guide-object={asset.id} ref={setGuideContainer}>
          {guideContainer ? <ActionGuideCard container={guideContainer} /> : null}
          <section className="ops-form-section">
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
          {secretSupports(asset, "ssh_key") || references.length > 0 ? (
            <section className="ops-form-section">
              <header className="ops-form-section__header ops-secret-detail__section-heading">
                <h3 className="ops-form-section__title">{t("secrets.usageTitle")}</h3>
                {secretSupports(asset, "ssh_key") ? (
                  <FieldHelp
                    label={t("secrets.boundServers")}
                    help={t("secrets.serverBindingHint")}
                  />
                ) : null}
              </header>
              {secretSupports(asset, "ssh_key") ? (
                <div className="ops-secret-reference-row">
                  <span className="ops-muted">{t("secrets.boundServers")}</span>
                  <div className="ops-secret-tag-list">
                    {boundServers.map((server) => (
                      <span className="ops-secret-tag" key={server}>
                        <IqujiIcon decorative name="server" size={12} />
                        {server}
                      </span>
                    ))}
                    {!boundServers.length ? (
                      <span className="ops-muted">{t("secrets.unbound")}</span>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {references.map((group) => (
                <div className="ops-secret-reference-row" key={group.title}>
                  <span className="ops-muted">{t(group.title)}</span>
                  <div className="ops-secret-tag-list">
                    {group.items.map((reference) => (
                      <span className="ops-secret-tag" key={reference}>
                        {reference}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ) : null}
          <details className="ops-secret-technical">
            <summary>
              <IqujiIcon decorative name="chevron-right" size={15} />
              {t("secrets.technicalDetails")}
            </summary>
            <div className="ops-secret-meta-grid">
              {[
                ["secrets.secretRef", asset.secretRef],
                ["secrets.maskedSummary", asset.maskedSummary],
                ["secrets.materialFingerprint", asset.fingerprint],
              ].map(([label, value]) => (
                <div className="ops-secret-meta-item" key={label}>
                  <span className="ops-secret-meta-item__label">
                    {t(label ?? "secrets.secretRef")}
                  </span>
                  <SecretCopySnippet label={t(label ?? "secrets.secretRef")} value={value ?? ""} />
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
