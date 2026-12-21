import { IqujiButton, IqujiInput } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog, IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Domain } from "@/contracts/types";
import { deleteDomain, fetchDomains } from "@/features/domains/api";
import { DomainTreeCell, visibleDomainRows } from "@/features/domains/DomainTree";
import { DomainDialog } from "@/features/domains/EntityDialog";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import "@/features/plugins/plugin-catalog.css";

// 保留导出名兼容已有引用；本页只维护域名资产。
export function DomainCertificatesSection() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const notify = useOperationNotice();
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [selectedId, setSelectedId] = useState("");
  const [dialog, setDialog] = useState<{ domain: Domain | null } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Domain | null>(null);
  const items = domains.data?.items ?? [];
  useAutomationScope(
    "domains",
    selectedId || "domains",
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
    { ready: !domains.isPending && !domains.error },
  );
  const selected = items.find((item) => item.id === selectedId);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["domains"] });
  const remove = useMutation({
    mutationFn: () => {
      if (!pendingDelete) throw Error("DOMAIN_NOT_FOUND");
      return deleteDomain(pendingDelete.id);
    },
    onSuccess: async () => {
      setSelectedId("");
      setPendingDelete(null);
      notify(t("domains.assetDeleted"));
      await refresh();
    },
  });
  useOperationError(remove.error, t("domains.deleteFailed"));
  const rows = visibleDomainRows(items, collapsed, search);
  const columns: IqujiDataTableColumn<(typeof rows)[number]>[] = [
    {
      id: "name",
      header: t("domains.colDomain"),
      cell: ({ row }) => (
        <DomainTreeCell
          node={row.original}
          collapsed={collapsed.has(row.original.domain.id)}
          searching={Boolean(search.trim())}
          onToggle={() =>
            setCollapsed((old) => {
              const next = new Set(old);
              const id = row.original.domain.id;
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
        />
      ),
    },
    {
      id: "parent",
      header: t("certificateWorkspace.parent"),
      cell: ({ row }) => <span className="ops-muted">{row.original.parent?.name ?? "—"}</span>,
    },
    {
      id: "created",
      header: t("certificateWorkspace.created"),
      cell: ({ row }) => new Date(row.original.domain.createdAt).toLocaleDateString(locale),
    },
  ];
  return (
    <IqujiSettingsContent
      title={t("certificateWorkspace.domainsTitle")}
      description={t("certificateWorkspace.domainsDescription")}
      actions={
        <IqujiButton
          compact
          iconStart={<IqujiIcon decorative name="plus" />}
          onClick={() => setDialog({ domain: null })}
        >
          {t("domains.createDomain")}
        </IqujiButton>
      }
    >
      <IqujiInput
        aria-label={t("certificateWorkspace.searchDomains")}
        placeholder={t("certificateWorkspace.searchDomains")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {domains.error ? (
        <RequestErrorNotice
          title={t("domains.assetsLoadError")}
          message={errorMessage(domains.error, t)}
        />
      ) : null}
      <IqujiDataTable
        columns={columns}
        data={rows}
        busy={domains.isPending}
        label={t("domains.domainsListLabel")}
        emptyTitle={t("certificateWorkspace.domainsEmpty")}
        emptyBody={t("certificateWorkspace.domainsEmptyBody")}
        rowKey={(row) => row.domain.id}
        onRowClick={(row) => setSelectedId(row.domain.id)}
      />
      <ExpandableFormDialog
        guide
        open={Boolean(selected)}
        width="500px"
        title={selected?.name ?? t("certificateWorkspace.domainDetails")}
        description={t("certificateWorkspace.domainsDescription")}
        onOpenChange={(next) => {
          if (!next) setSelectedId("");
        }}
        actions={
          selected ? (
            <>
              <IqujiButton variant="danger" onClick={() => setPendingDelete(selected)}>
                {t("common.delete")}
              </IqujiButton>
              <IqujiButton
                onClick={() => {
                  setSelectedId("");
                  setDialog({ domain: selected });
                }}
              >
                {t("common.edit")}
              </IqujiButton>
            </>
          ) : null
        }
      >
        {selected ? (
          <dl className="ops-plugin-facts" data-ops-guide-object={selected.id}>
            <dt>{t("domains.fieldDomain")}</dt>
            <dd>{selected.name}</dd>
            <dt>{t("certificateWorkspace.parent")}</dt>
            <dd>{items.find((item) => item.id === selected.parentDomainId)?.name ?? "—"}</dd>
            <dt>{t("certificateWorkspace.created")}</dt>
            <dd>{new Date(selected.createdAt).toLocaleString(locale)}</dd>
          </dl>
        ) : null}
      </ExpandableFormDialog>
      <DomainDialog
        open={dialog !== null}
        domain={dialog?.domain}
        domains={items}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        onSaved={() => void refresh()}
      />
      <IqujiConfirmDialog
        open={Boolean(pendingDelete)}
        title={t("domains.confirmDeleteTitle")}
        description={
          pendingDelete ? t("domains.deleteDomainConfirm", { name: pendingDelete.name }) : undefined
        }
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setPendingDelete(null);
        }}
      />
    </IqujiSettingsContent>
  );
}
