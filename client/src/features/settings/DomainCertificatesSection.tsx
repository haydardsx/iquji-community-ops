import { IqujiButton } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { Domain } from "@/contracts/types";
import { deleteDomain, fetchDomainAssets } from "@/features/domains/api";
import { DomainDialog } from "@/features/domains/DomainDialog";
import { DomainServerBindingDetails } from "@/features/domains/DomainServerBindingDetails";
import { DomainTreeCell, visibleDomainRows } from "@/features/domains/DomainTree";
import { fetchServerAssets } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { AssetListContent } from "@/shared/ui/asset-list-content";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";

export function DomainCertificatesSection() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const notify = useOperationNotice();
  const domains = useQuery({ queryKey: ["domains", "assets"], queryFn: fetchDomainAssets });
  const servers = useQuery({ queryKey: ["servers", "assets"], queryFn: fetchServerAssets });
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const { domainId: selectedId } = useSearch({ from: "/domains" });
  const navigate = useNavigate({ from: "/domains" });
  function setSelectedId(id: string) {
    void navigate({
      search: (previous) => ({ ...previous, domainId: id || undefined }),
      replace: true,
    });
  }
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
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["domains"] }),
      queryClient.invalidateQueries({ queryKey: ["domain-dns-check"] }),
    ]);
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
      id: "servers",
      header: t("domainServer.associatedServers"),
      cell: ({ row }) =>
        (row.original.domain.serverIds ?? [])
          .map((id) => servers.data?.items.find((server) => server.id === id)?.name ?? id)
          .join(" · ") || "—",
    },
    {
      id: "created",
      header: t("certificateWorkspace.created"),
      cell: ({ row }) => new Date(row.original.domain.createdAt).toLocaleDateString(locale),
    },
  ];
  return (
    <AssetListContent
      title={t("certificateWorkspace.domainsTitle")}
      search={search}
      onSearch={setSearch}
      placeholder={t("certificateWorkspace.searchDomains")}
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
        className="ops-domain-detail-dialog"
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
                data-ops-guide-domain-edit={selected.id}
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
          <div className="ops-domain-detail" data-ops-guide-object={selected.id}>
            <dl className="ops-domain-detail__meta">
              <div>
                <dt>{t("domains.fieldDomain")}</dt>
                <dd>{selected.name}</dd>
              </div>
              <div>
                <dt>{t("certificateWorkspace.parent")}</dt>
                <dd>{items.find((item) => item.id === selected.parentDomainId)?.name ?? "—"}</dd>
              </div>
              <div>
                <dt>{t("certificateWorkspace.created")}</dt>
                <dd>
                  <time dateTime={selected.createdAt}>
                    {new Date(selected.createdAt).toLocaleString(locale)}
                  </time>
                </dd>
              </div>
            </dl>
            <DomainServerBindingDetails
              key={selected.id}
              domain={selected}
              servers={servers.data?.items ?? []}
            />
          </div>
        ) : null}
      </ExpandableFormDialog>
      <DomainDialog
        open={dialog !== null}
        domain={dialog?.domain}
        domains={items}
        servers={servers.data?.items ?? []}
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
    </AssetListContent>
  );
}
