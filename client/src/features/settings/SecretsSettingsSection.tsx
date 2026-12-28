import {
  IqujiButton,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { WorkspaceSidebar } from "@/app/shell";
import type { SecretAsset } from "@/contracts/types";
import {
  deleteSecretAsset,
  fetchSecretAssets,
  fetchSecretDeletePreview,
  fetchSecretTags,
  SECRET_ASSETS_QUERY_KEY,
  SECRET_TAGS_QUERY_KEY,
} from "@/features/secrets/api";
import { GenericSecretDrawer } from "@/features/secrets/GenericSecretDrawer";
import { SecretAssetGrid } from "@/features/secrets/SecretAssetGrid";
import { SecretDetailDrawer } from "@/features/secrets/SecretDetailDrawer";
import { SecretRotationDrawer } from "@/features/secrets/SecretRotationDrawer";
import { SecretTagsDrawer } from "@/features/secrets/SecretTagsDrawer";
import {
  DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY,
  DEV_SECRET_PREVIEW_SERVERS_QUERY_KEY,
  DEV_SECRET_PREVIEW_TAGS_QUERY_KEY,
  mergeDevSecretPreviewAssets,
  mergeDevSecretPreviewServers,
  mergeDevSecretPreviewTags,
} from "@/features/secrets/secret-detail-dev-preview";
import { describeDeleteImpact, filterByQuery } from "@/features/secrets/secrets-model";
import { fetchServerAssets } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { AssetListContent } from "@/shared/ui/asset-list-content";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import { SelectionCard } from "@/shared/ui/selection-card";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import "@/features/secrets/secret-assets.css";

/** 密钥与凭据工作区：左侧展示标签分类侧栏，右侧按所选标签展示并管理凭据列表。 */
export function SecretsSettingsSection() {
  const { t } = useI18n();
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [tagId, setTagId] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  useAutomationOpener("secret.tags", () => setTagsOpen(true));
  useAutomationOpener("secret.create", () => setCreateOpen(true));
  const { assetId: selectedId } = useSearch({ from: "/secrets" });
  const navigate = useNavigate({ from: "/secrets" });
  function setSelectedId(id: string) {
    void navigate({
      search: (previous) => ({ ...previous, assetId: id || undefined }),
      replace: true,
    });
  }
  const [rotate, setRotate] = useState<SecretAsset | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SecretAsset | null>(null);

  const assets = useQuery({
    queryKey: import.meta.env.DEV ? DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY : SECRET_ASSETS_QUERY_KEY,
    queryFn: async () => {
      try {
        const result = await fetchSecretAssets();
        return { ...result, items: mergeDevSecretPreviewAssets(result.items) };
      } catch (error) {
        if (!import.meta.env.DEV) throw error;
        return { items: mergeDevSecretPreviewAssets([]) };
      }
    },
    refetchInterval: 5000,
  });
  const tags = useQuery({
    queryKey: import.meta.env.DEV ? DEV_SECRET_PREVIEW_TAGS_QUERY_KEY : SECRET_TAGS_QUERY_KEY,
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
  const servers = useQuery({
    queryKey: import.meta.env.DEV ? DEV_SECRET_PREVIEW_SERVERS_QUERY_KEY : ["servers", "assets"],
    queryFn: async () => {
      try {
        const result = await fetchServerAssets();
        return { ...result, items: mergeDevSecretPreviewServers(result.items) };
      } catch (error) {
        if (!import.meta.env.DEV) throw error;
        return { items: mergeDevSecretPreviewServers([]) };
      }
    },
  });
  const items = assets.data?.items ?? [];
  const tagItems = tags.data?.items ?? [];

  useEffect(() => {
    if (tags.data && tagId && !tagItems.some((item) => item.id === tagId)) {
      setTagId("");
    }
  }, [tagId, tagItems, tags.data]);

  useAutomationScope(
    "secrets",
    selectedId || "secrets",
    "",
    undefined,
    {
      details: {
        run: (id) => {
          if (!items.some((item) => item.id === id)) throw Error("AUTOMATION_OBJECT_DELETED");
          setSelectedId(id);
        },
      },
    },
    { ready: !assets.isPending && !assets.error },
  );

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const asset of items) {
      for (const id of asset.tagIds ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [items]);

  const filteredTags = useMemo(() => {
    const keyword = tagQuery.trim().toLowerCase();
    if (!keyword) return tagItems;
    return tagItems.filter((tag) => tag.name.toLowerCase().includes(keyword));
  }, [tagItems, tagQuery]);

  const serverList = servers.data?.items ?? [];
  const visible = filterByQuery(
    items.filter((asset) => !tagId || asset.tagIds?.includes(tagId)),
    query,
    serverList,
  );

  const preview = useQuery({
    queryKey: ["secret-delete-preview", pendingDelete?.id],
    queryFn: () => fetchSecretDeletePreview(pendingDelete?.id ?? ""),
    enabled: Boolean(pendingDelete),
  });
  const remove = useMutation({
    mutationFn: () => deleteSecretAsset(pendingDelete?.id ?? ""),
    onSuccess: async () => {
      setPendingDelete(null);
      setSelectedId("");
      await client.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY });
    },
  });
  useOperationError(remove.error, t("common.opFailed"));

  return (
    <>
      <WorkspaceSidebar>
        <ScopeMasterPanel
          title={t("secrets.tags")}
          count={tagItems.length}
          action={
            <IqujiIconButton
              compact
              variant="ghost"
              label={t("secrets.manageTags")}
              icon={<IqujiIcon decorative name="pencil" />}
              onClick={() => setTagsOpen(true)}
              data-ops-guide-action="secret.tags.open"
            />
          }
          search={
            <IqujiInput
              aria-label={t("secrets.searchTagsAria")}
              placeholder={t("secrets.searchTagsPlaceholder")}
              value={tagQuery}
              onChange={(event) => setTagQuery(event.currentTarget.value)}
            />
          }
        >
          {tags.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
          {!tagQuery.trim() ? (
            <SelectionCard
              active={tagId === ""}
              icon="key-round"
              title={t("secrets.allTags")}
              trailing={<span className="ops-master-sidebar__count">{items.length}</span>}
              onClick={() => setTagId("")}
            />
          ) : null}
          {filteredTags.map((tag) => (
            <SelectionCard
              key={tag.id}
              active={tagId === tag.id}
              icon="filter"
              title={tag.name}
              trailing={
                <span className="ops-master-sidebar__count">{tagCounts.get(tag.id) ?? 0}</span>
              }
              onClick={() => setTagId(tag.id)}
            />
          ))}
          {tags.data && filteredTags.length === 0 ? (
            <IqujiEmptyState
              title={tagQuery.trim() ? t("secrets.emptySearchTitle") : t("secrets.noTags")}
            />
          ) : null}
        </ScopeMasterPanel>
      </WorkspaceSidebar>

      <div className="ops-workbench__center ops-secret-workspace">
        <AssetListContent
          title={t("secrets.title")}
          count={t("secrets.totalCount", { count: visible.length })}
          search={query}
          onSearch={setQuery}
          searchHint={t("secrets.searchPlaceholder")}
          placeholder={t("secrets.searchAria")}
          actions={
            <>
              <OperationHistoryButton scope={{ category: "secrets" }} />
              <IqujiButton
                compact
                iconStart={<IqujiIcon decorative name="plus" />}
                onClick={() => setCreateOpen(true)}
                data-ops-guide-action="secret.create"
              >
                {t("secrets.newSecret")}
              </IqujiButton>
            </>
          }
        >
          {assets.error || tags.error ? (
            <RequestErrorNotice
              title={t("secrets.loadError")}
              message={errorMessage(assets.error ?? tags.error, t)}
            />
          ) : null}

          <SecretAssetGrid
            assets={visible}
            tags={tagItems}
            servers={serverList}
            loading={assets.isPending}
            filtered={Boolean(query.trim() || tagId)}
            onOpen={setSelectedId}
            onRotate={setRotate}
            onDelete={setPendingDelete}
          />
        </AssetListContent>
      </div>

      <GenericSecretDrawer
        open={createOpen}
        initialTagIds={tagId ? [tagId] : undefined}
        onOpenChange={setCreateOpen}
      />
      <SecretTagsDrawer open={tagsOpen} onClose={() => setTagsOpen(false)} />
      <SecretDetailDrawer
        asset={items.find((item) => item.id === selectedId) ?? null}
        servers={serverList}
        onChanged={() => undefined}
        onOpenChange={(open) => {
          if (!open) setSelectedId("");
        }}
      />
      <SecretRotationDrawer
        asset={rotate}
        open={Boolean(rotate)}
        onOpenChange={(open) => {
          if (!open) setRotate(null);
        }}
      />
      <IqujiConfirmDialog
        closeLabel={t("common.close")}
        open={Boolean(pendingDelete)}
        title={t("secrets.deleteTitle")}
        description={
          pendingDelete && preview.data
            ? describeDeleteImpact(preview.data, pendingDelete.name, t)
            : t("secrets.readingSecrets")
        }
        confirmDisabled={!preview.data || preview.data.blocked}
        confirmLoading={remove.isPending}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => remove.mutate()}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      />
    </>
  );
}
