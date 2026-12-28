import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiField,
  IqujiIconButton,
  IqujiInput,
  IqujiTag,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  deleteSecretTag,
  fetchSecretAssets,
  fetchSecretTags,
  SECRET_ASSETS_QUERY_KEY,
  SECRET_TAGS_QUERY_KEY,
  saveSecretTag,
} from "./api";

/** 密钥标签管理弹窗：提供紧凑输入栏、关联密钥计数及平铺清单管理。 */
export function SecretTagsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const tags = useQuery({
    queryKey: SECRET_TAGS_QUERY_KEY,
    queryFn: fetchSecretTags,
    refetchInterval: open ? 2000 : false,
  });
  const assets = useQuery({
    queryKey: SECRET_ASSETS_QUERY_KEY,
    queryFn: fetchSecretAssets,
    enabled: open,
  });
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string>();
  const operation = useConfirmedOperation();

  useEffect(() => {
    if (!open) {
      setName("");
      setEditingId(undefined);
    }
  }, [open]);

  useAutomationScope(
    "secret-tags",
    "secrets",
    "",
    undefined,
    {
      edit: {
        run: (id) => {
          const tag = tags.data?.items.find((item) => item.id === id);
          if (tag) {
            setEditingId(id);
            setName(tag.name);
          }
        },
      },
    },
    { ready: open && !tags.isPending, editingId: editingId ?? "" },
  );

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const asset of assets.data?.items ?? []) {
      for (const id of asset.tagIds ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [assets.data?.items]);

  const run = async (removeId?: string) => {
    try {
      await operation.submit({
        action: removeId ? "delete_secret_tag" : "save_secret_tag",
        targetKind: "secret_tag",
        targetId: removeId ?? editingId,
        label: t(removeId ? "common.delete" : "common.save"),
        create: (key) =>
          removeId ? deleteSecretTag(removeId, key) : saveSecretTag(name.trim(), editingId, key),
      });
      setName("");
      setEditingId(undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: SECRET_TAGS_QUERY_KEY }),
        client.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY }),
      ]);
    } catch {
      /* 统一确认链路负责错误反馈。 */
    }
  };

  const close = async () => {
    if (operation.isPending) return;
    await operation.cancelPending();
    onClose();
  };

  const tagItems = tags.data?.items ?? [];

  return (
    <ExpandableFormDialog
      guide
      open={open}
      width="520px"
      onOpenChange={(next) => {
        if (!next) void close();
      }}
      title={t("secrets.manageTags")}
      description={t("secrets.tagDescription")}
    >
      <div className="ops-form-stack" data-ops-guide-action="secret.tags">
        {tags.error ? (
          <RequestErrorNotice
            title={t("secrets.loadError")}
            message={errorMessage(tags.error, t)}
          />
        ) : null}

        <div className="ops-tag-editor-bar">
          <div className="ops-tag-editor-bar__field">
            <IqujiField label={t(editingId ? "secrets.tagEditingLabel" : "secrets.tagName")}>
              <IqujiInput
                value={name}
                disabled={operation.isPending}
                placeholder={t("secrets.tagNamePlaceholder")}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && name.trim() && !operation.isPending) {
                    event.preventDefault();
                    void run();
                  }
                }}
                data-ops-guide-field="secret.tagName"
              />
            </IqujiField>
          </div>
          <div className="ops-tag-editor-bar__actions">
            {editingId ? (
              <IqujiButton
                variant="secondary"
                disabled={operation.isPending}
                onClick={() => {
                  setEditingId(undefined);
                  setName("");
                }}
              >
                {t("common.cancel")}
              </IqujiButton>
            ) : null}
            <IqujiButton
              disabled={!name.trim() || operation.isPending}
              loading={operation.isPending}
              iconStart={<IqujiIcon decorative name={editingId ? "check" : "plus"} size={14} />}
              onClick={() => void run()}
              data-ops-guide-action="secret.tag.save"
            >
              {t(editingId ? "common.save" : "secrets.addTag")}
            </IqujiButton>
          </div>
        </div>

        <section className="ops-tag-list-section" aria-label={t("secrets.tagsListTitle")}>
          <header className="ops-tag-list-section__head">
            <span className="ops-tag-list-section__title">{t("secrets.tagsListTitle")}</span>
            <IqujiBadge tone="neutral">{tagItems.length}</IqujiBadge>
          </header>

          {tagItems.length ? (
            <div className="iquji-settings-section__rows">
              {tagItems.map((tag) => {
                const count = tagCounts.get(tag.id) ?? 0;
                const isEditing = editingId === tag.id;
                return (
                  <div
                    key={tag.id}
                    className="ops-secret-tag-row"
                    data-ops-guide-object={tag.id}
                    data-editing={isEditing || undefined}
                  >
                    <div className="ops-secret-tag-row__meta">
                      <IqujiTag
                        tone={isEditing ? "info" : "neutral"}
                        iconStart={<IqujiIcon decorative name="filter" size={12} />}
                      >
                        {tag.name}
                      </IqujiTag>
                      <span className="ops-muted ops-text-caption">
                        {count > 0
                          ? t("secrets.tagLinkedCount", { count })
                          : t("secrets.tagUnused")}
                      </span>
                    </div>
                    <div className="ops-secret-tag-row__actions">
                      <IqujiIconButton
                        compact
                        variant="ghost"
                        label={t("common.edit")}
                        icon={<IqujiIcon decorative name="pencil" size={14} />}
                        disabled={operation.isPending}
                        onClick={() => {
                          setEditingId(tag.id);
                          setName(tag.name);
                        }}
                        data-ops-guide-action="secret.tag.edit"
                      />
                      <IqujiIconButton
                        compact
                        variant="ghost"
                        label={t("common.delete")}
                        icon={<IqujiIcon decorative name="trash" size={14} />}
                        disabled={operation.isPending}
                        onClick={() => void run(tag.id)}
                        data-ops-guide-action="secret.tag.delete"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <IqujiEmptyState title={t("secrets.noTags")} />
          )}
        </section>
      </div>
    </ExpandableFormDialog>
  );
}
