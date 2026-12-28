import {
  IqujiEmptyState,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { WorkspaceSidebar } from "@/app/shell";
import type { Server } from "@/contracts/types";
import { deleteServer, fetchServerAssets } from "@/features/servers/api";
import { ServerDetail } from "@/features/servers/ServerDetail";
import { ServerDialog } from "@/features/servers/ServerDialog";
import { resolveSelectedServer } from "@/features/servers/selection";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import { SelectionCard } from "@/shared/ui/selection-card";

export function ServersPage() {
  const queryClient = useQueryClient();
  const notify = useIqujiNotification();
  const { t } = useI18n();
  const { serverId, tab, resource } = useSearch({ from: "/servers" });
  const navigate = useNavigate({ from: "/servers" });
  const selectServer = (id?: string) =>
    navigate({ search: (previous) => ({ ...previous, serverId: id }), replace: true });
  const [dialog, setDialog] = useState<"create" | "edit" | null>(null);
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Server | null>(null);

  const servers = useQuery({
    queryKey: ["servers", "assets"],
    queryFn: fetchServerAssets,
    refetchOnMount: "always",
  });
  const selected = resolveSelectedServer(servers.data?.items, serverId) ?? null;

  useAutomationScope("servers", selected?.id ?? "", tab === "runtime" ? "runtime" : "overview");
  useAutomationOpener("server.create", () => setDialog("create"));
  useAutomationOpener("server.edit", () => setDialog("edit"), Boolean(selected));
  const remove = useMutation({
    mutationFn: async () => {
      if (!pendingDelete) throw new Error(t("servers.deleteMissing"));
      return deleteServer(pendingDelete.id);
    },
    onSuccess: async () => {
      setPendingDelete(null);
      await queryClient.invalidateQueries({ queryKey: ["servers"] });
      if (serverId === pendingDelete?.id) await selectServer();
      notify.open({ title: t("servers.deleteSuccess"), tone: "success" });
    },
    onError: (error) =>
      notify.open({
        title: t("servers.deleteFailed"),
        description: errorMessage(error),
        tone: "danger",
        duration: 0,
      }),
  });

  const filteredServers = (servers.data?.items ?? []).filter((item) => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return true;
    return `${item.name} ${item.publicHost} ${item.privateHost ?? ""}`
      .toLowerCase()
      .includes(keyword);
  });

  return (
    <div className="ops-workbench-fill">
      {servers.isError ? (
        <RequestErrorNotice title={t("servers.loadError")} message={errorMessage(servers.error)} />
      ) : null}

      <WorkspaceSidebar>
        <ScopeMasterPanel
          action={
            <IqujiIconButton
              compact
              icon={<IqujiIcon decorative name="plus" />}
              data-ops-guide-open="server.create"
              data-ops-tutorial="workspace.servers"
              label={t("servers.newServer")}
              onClick={() => setDialog("create")}
              variant="ghost"
            />
          }
          count={filteredServers.length}
          search={
            <IqujiInput
              aria-label={t("servers.searchPlaceholder")}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder={t("servers.searchPlaceholder")}
              value={search}
            />
          }
          title={t("servers.title")}
        >
          {servers.isLoading ? <IqujiLoadingState label={t("common.loading")} /> : null}
          {servers.data && filteredServers.length === 0 ? (
            <IqujiEmptyState body={t("servers.emptyBody")} title={t("servers.emptyTitle")} />
          ) : null}
          {filteredServers.map((server) => {
            return (
              <SelectionCard
                active={server.id === selected?.id}
                icon="server"
                key={server.id}
                meta={`${server.publicHost}${server.privateHost ? ` · ${server.privateHost}` : ""}`}
                onClick={() => void selectServer(server.id)}
                status={
                  server.status === "online"
                    ? t("state.online")
                    : server.status === "offline"
                      ? t("state.offline")
                      : server.status === "running"
                        ? t("state.running")
                        : server.status === "connecting"
                          ? t("servers.statusConnecting")
                          : t("state.ready")
                }
                statusTone={
                  server.status === "running" || server.status === "online" ? "success" : "neutral"
                }
                title={server.name}
                trailing={
                  <span className="ops-row">
                    <OperationActivityDot
                      scope={{ serverId: server.id, navigation: "servers" }}
                      interactive
                    />
                  </span>
                }
              />
            );
          })}
        </ScopeMasterPanel>
      </WorkspaceSidebar>
      <div className="ops-workbench__center">
        {selected ? (
          <ServerDetail
            key={selected.id}
            onDelete={() => setPendingDelete(selected)}
            onEdit={() => setDialog("edit")}
            onOpenRuntime={() =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  serverId: selected.id,
                  tab: "runtime",
                  resource: undefined,
                }),
              })
            }
            server={selected}
            tab={tab}
            resource={resource}
          />
        ) : (
          <div className="ops-empty-surface">
            <IqujiEmptyState
              body={t("servers.emptySelectionBody")}
              title={t("servers.emptySelectionTitle")}
            />
          </div>
        )}
      </div>

      <ServerDialog
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        onSaved={async (server) => {
          await queryClient.invalidateQueries({ queryKey: ["servers"] });
          await selectServer(server.id);
        }}
        open={dialog !== null}
        server={dialog === "edit" ? selected : null}
      />

      <IqujiConfirmDialog
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLabel={t("common.delete")}
        confirmLoading={remove.isPending}
        description={
          pendingDelete ? t("servers.deleteDesc", { name: pendingDelete.name }) : undefined
        }
        onConfirm={() => remove.mutate()}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        open={pendingDelete !== null}
        title={t("servers.deleteTitle")}
      />
    </div>
  );
}
