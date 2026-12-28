import {
  IqujiBadge,
  IqujiButton,
  IqujiDropdownMenu,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import type { SecretAsset, SecretTag, Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { isDevSecretPreviewId } from "./secret-detail-dev-preview";
import { linkedServers, materialLabel, materialTone } from "./secrets-model";
import "./secret-grid.css";

/** 凭据卡片只展示资料和绑定摘要，不读取或展示密钥材料。 */
export function SecretAssetGrid({
  assets,
  tags,
  servers,
  loading,
  filtered,
  onOpen,
  onRotate,
  onDelete,
}: {
  assets: SecretAsset[];
  tags: SecretTag[];
  servers: Server[];
  loading: boolean;
  filtered: boolean;
  onOpen: (id: string) => void;
  onRotate: (asset: SecretAsset) => void;
  onDelete: (asset: SecretAsset) => void;
}) {
  const { t, locale } = useI18n();
  if (loading) return <IqujiLoadingState label={t("secrets.readingSecrets")} />;
  if (assets.length === 0) {
    return (
      <div className="ops-secret-grid__empty">
        <IqujiEmptyState
          title={t(filtered ? "secrets.emptySearchTitle" : "secrets.emptyTitle")}
          body={t(filtered ? "secrets.emptySearchDesc" : "secrets.genericDescription")}
        />
      </div>
    );
  }
  return (
    <section className="ops-secret-grid" aria-label={t("secrets.tableLabel")}>
      {assets.map((asset) => {
        const names = linkedServers(asset.id, servers);
        const date = new Date(asset.updatedAt);
        const assetTags = (asset.tagIds ?? []).flatMap((id) => {
          const tag = tags.find((item) => item.id === id);
          return tag ? [tag] : [];
        });
        return (
          <article className="ops-secret-card" key={asset.id}>
            <div className="ops-secret-card__head">
              <IqujiButton
                variant="ghost"
                className="ops-secret-card__open"
                onClick={() => onOpen(asset.id)}
              >
                <span className="ops-secret-card__icon">
                  <OpsIcon decorative name="key-round" size={15} />
                </span>
                <span className="ops-secret-card__name">
                  <strong>{asset.name}</strong>
                  {asset.description ? <small>{asset.description}</small> : null}
                </span>
              </IqujiButton>
              <IqujiDropdownMenu
                ariaLabel={t("secrets.actionMenuAria", { name: asset.name })}
                trigger={
                  <IqujiIconButton
                    compact
                    variant="ghost"
                    className="ops-secret-card__menu"
                    label={t("secrets.actionMore")}
                    icon={<OpsIcon decorative name="more" size={15} />}
                  />
                }
                items={[
                  { key: "edit", label: t("common.edit"), onSelect: () => onOpen(asset.id) },
                  ...(isDevSecretPreviewId(asset.id)
                    ? []
                    : [
                        {
                          key: "rotate",
                          label: t("secrets.rotate"),
                          onSelect: () => onRotate(asset),
                        },
                        {
                          key: "delete",
                          label: t("common.delete"),
                          onSelect: () => onDelete(asset),
                        },
                      ]),
                ]}
              />
            </div>
            <div className="ops-secret-card__status-row">
              <div className="ops-secret-card__tags">
                {assetTags.map((tag) => (
                  <IqujiBadge key={tag.id}>{tag.name}</IqujiBadge>
                ))}
                {!assetTags.length ? <span className="ops-muted">—</span> : null}
              </div>
              <span
                className="ops-secret-card__material"
                data-tone={materialTone(asset.materialStatus)}
              >
                {materialLabel(asset.materialStatus, t)}
              </span>
            </div>
            <footer className="ops-secret-card__footer">
              <span className="ops-secret-card__servers" title={names.join(" · ")}>
                {names.length ? (
                  <>
                    <OpsIcon decorative name="server" size={13} />
                    <strong>{names[0]}</strong>
                    {names.length > 1 ? <small>+{names.length - 1}</small> : null}
                  </>
                ) : (
                  <span className="ops-muted">{t("secrets.unbound")}</span>
                )}
              </span>
              <time dateTime={Number.isNaN(date.getTime()) ? undefined : asset.updatedAt}>
                {Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale)}
              </time>
            </footer>
          </article>
        );
      })}
    </section>
  );
}
