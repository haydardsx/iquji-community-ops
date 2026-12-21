import {
  IqujiBadge,
  IqujiButton,
  IqujiDropdownMenu,
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { SecretDetailDrawer } from "@/features/secrets/SecretDetailDrawer";
import { SecretRotationDrawer } from "@/features/secrets/SecretRotationDrawer";
import { SecretTagsDrawer } from "@/features/secrets/SecretTagsDrawer";
import {
  describeDeleteImpact,
  filterByQuery,
  linkedServers,
  materialLabel,
  materialTone,
} from "@/features/secrets/secrets-model";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import { SelectionCard } from "@/shared/ui/selection-card";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import "@/features/secrets/secret-assets.css";

/** 密钥与凭据工作区：左侧展示标签分类侧栏，右侧按所选标签展示并管理凭据列表。 */
export function SecretsSettingsSection() {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [tagId, setTagId] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  useAutomationOpener("secret.tags", () => setTagsOpen(true));
  useAutomationOpener("secret.create", () => setCreateOpen(true));
  const [selectedId, setSelectedId] = useState("");
  const [rotate, setRotate] = useState<SecretAsset | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SecretAsset | null>(null);

  const assets = useQuery({
    queryKey: SECRET_ASSETS_QUERY_KEY,
    queryFn: fetchSecretAssets,
    refetchInterval: 5000,
  });
  const tags = useQuery({ queryKey: SECRET_TAGS_QUERY_KEY, queryFn: fetchSecretTags });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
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

  const activeTag = tagItems.find((item) => item.id === tagId);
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

  const columns: IqujiDataTableColumn<SecretAsset>[] = [
    {
      accessorKey: "name",
      header: t("common.name"),
      cell: ({ row: { original } }) => (
        <div className="ops-secret-list-name">
          <IqujiIcon decorative name="key-round" size={17} />
          <div className="ops-secret-list-name__text">
            <strong>{original.name}</strong>
            {original.description ? <small>{original.description}</small> : null}
          </div>
        </div>
      ),
    },
    {
      id: "tags",
      header: t("secrets.tags"),
      cell: ({ row: { original } }) => (
        <div className="ops-secret-tags">
          {(original.tagIds ?? []).map((id) => {
            const tag = tagItems.find((item) => item.id === id);
            return tag ? <IqujiBadge key={id}>{tag.name}</IqujiBadge> : null;
          })}
          {!original.tagIds?.length ? <span className="ops-muted">—</span> : null}
        </div>
      ),
    },
    {
      id: "material",
      header: t("secrets.colMaterial"),
      cell: ({ row: { original } }) => (
        <IqujiBadge tone={materialTone(original.materialStatus)}>
          {materialLabel(original.materialStatus, t)}
        </IqujiBadge>
      ),
    },
    {
      id: "servers",
      header: t("secrets.boundServers"),
      cell: ({ row }) => {
        const names = linkedServers(row.original.id, serverList);
        return (
          <span className="ops-secret-server-summary" title={names.join(" · ")}>
            {names[0] || "—"}
            {names.length > 1 ? <small>+{names.length - 1}</small> : null}
          </span>
        );
      },
    },
    {
      id: "updated",
      header: t("secrets.lastModified"),
      cell: ({ row }) => new Date(row.original.updatedAt).toLocaleDateString(locale),
    },
    {
      id: "actions",
      header: t("secrets.colActions"),
      cell: ({ row: { original } }) => (
        <div data-no-row-click>
          <IqujiDropdownMenu
            ariaLabel={t("secrets.colActions")}
            trigger={
              <IqujiButton compact variant="ghost">
                <IqujiIcon decorative name="menu" />
              </IqujiButton>
            }
            items={[
              { key: "edit", label: t("common.edit"), onSelect: () => setSelectedId(original.id) },
              { key: "rotate", label: t("secrets.rotate"), onSelect: () => setRotate(original) },
              {
                key: "delete",
                label: t("common.delete"),
                onSelect: () => setPendingDelete(original),
              },
            ]}
          />
        </div>
      ),
    },
  ];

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

      <div className="ops-workbench__center ops-secrets-workspace__main">
        <header className="ops-secret-workspace-header">
          <div className="ops-secret-workspace-header__title">
            <h1>{activeTag ? activeTag.name : t("secrets.title")}</h1>
            <span className="ops-muted">{t("secrets.totalCount", { count: visible.length })}</span>
          </div>
          <div className="ops-secret-workspace-header__actions">
            <OperationHistoryButton scope={{ category: "secrets" }} />
            <IqujiButton
              compact
              iconStart={<IqujiIcon decorative name="plus" />}
              onClick={() => setCreateOpen(true)}
              data-ops-guide-action="secret.create"
            >
              {t("secrets.newSecret")}
            </IqujiButton>
          </div>
        </header>
        {assets.error || tags.error ? (
          <RequestErrorNotice
            title={t("secrets.loadError")}
            message={errorMessage(assets.error ?? tags.error, t)}
          />
        ) : null}

        <div className="ops-secret-assets-toolbar">
          <div className="ops-secret-assets-toolbar__search">
            <IqujiInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t("secrets.searchAria")}
              placeholder={t("secrets.searchPlaceholder")}
            />
          </div>
        </div>

        <IqujiDataTable
          columns={columns}
          data={visible}
          rowKey={(row) => row.id}
          onRowClick={(row) => setSelectedId(row.id)}
          busy={assets.isPending}
          label={t("secrets.tableLabel")}
          emptyTitle={t("secrets.emptyTitle")}
          emptyBody={t("secrets.genericDescription")}
        />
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
