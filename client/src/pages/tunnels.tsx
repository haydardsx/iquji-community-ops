import {
  IqujiEmptyState,
  IqujiLoadingState,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { workspacePages } from "@/contracts/pages";
import type { FrpTunnel, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { fetchPluginInstances, pluginQueryKey } from "@/features/plugins/api";
import { ServerInstanceCard } from "@/features/plugins/ServerInstanceCard";

import { deleteTunnel, fetchTunnelServers, fetchTunnels } from "@/features/tunnels/api";
import { TunnelDetail } from "@/features/tunnels/TunnelDetail";
import { TunnelDialog } from "@/features/tunnels/TunnelDialog";
import { TunnelGrid } from "@/features/tunnels/TunnelGrid";
import {
  resolveTunnelWorkspaceSelection,
  tunnelsForServer,
} from "@/features/tunnels/tunnel-workspace-selection";
import { isTunnelActive } from "@/features/tunnels/utils";
import { errorMessage } from "@/shared/api/client";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { toOperationRun } from "@/shared/operations/task-response";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "@/features/tunnels/tunnel-workspace.css";

export function TunnelsPage() {
  const queryClient = useQueryClient();
  const notify = useIqujiNotification();
  const { t } = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTunnel, setEditingTunnel] = useState<FrpTunnel | null>(null);
  const routeSearch = useSearch({ from: workspacePages.plugins.path });
  const navigate = useNavigate({ from: workspacePages.plugins.path });
  const [pendingDelete, setPendingDelete] = useState<FrpTunnel | null>(null);
  const operation = useConfirmedOperation();
  const openCreate = () => {
    setEditingTunnel(null);
    setDialogOpen(true);
  };

  const tunnels = useQuery({ queryKey: ["tunnels"], queryFn: fetchTunnels });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchTunnelServers });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const workspaceSelection = resolveTunnelWorkspaceSelection(
    routeSearch.serverId,
    routeSearch.tunnelId,
    servers.data?.items ?? [],
    tunnels.data?.items ?? [],
  );
  const selectedServerId = workspaceSelection.serverId;
  const selectedServer = servers.data?.items.find((server) => server.id === selectedServerId);
  const selectedTunnel = workspaceSelection.tunnel;
  const selectedInstance = (instances.data?.items ?? []).find(
    (instance) => instance.pluginId === "iquops-frps" && instance.serverId === selectedServerId,
  );
  const metrics = selectedServer?.health?.metrics as ServerRuntimeMetrics | undefined;
  useAutomationScope(
    "tunnels",
    selectedTunnel?.id ?? selectedServerId ?? "",
    "",
    undefined,
    undefined,
    {
      ready: servers.isSuccess && tunnels.isSuccess && instances.isSuccess,
    },
  );
  useAutomationOpener(
    "tunnel.edit",
    () => setEditingTunnel(selectedTunnel),
    Boolean(selectedInstance && selectedTunnel),
  );
  const serverMap = useMemo(() => {
    const map = new Map<string, Server>();
    for (const server of servers.data?.items ?? []) map.set(server.id, server);
    return map;
  }, [servers.data]);

  useEffect(() => {
    if (
      !routeSearch.serverId &&
      selectedServerId &&
      servers.isSuccess &&
      (!routeSearch.tunnelId || tunnels.isSuccess)
    ) {
      void navigate({
        search: (current) => ({
          ...current,
          pluginId: "iquops-frps",
          tab: "tunnels",
          serverId: selectedServerId,
        }),
        replace: true,
      });
    }
  }, [
    navigate,
    routeSearch.serverId,
    routeSearch.tunnelId,
    selectedServerId,
    servers.isSuccess,
    tunnels.isSuccess,
  ]);

  // 同一服务器只允许一个活动穿透，新建时必须排除已有活动隧道的服务器。
  const activeServerIds = useMemo(
    () =>
      new Set(
        (tunnels.data?.items ?? [])
          .filter((tunnel) => isTunnelActive(tunnel.status))
          .map((tunnel) => tunnel.serverId),
      ),
    [tunnels.data],
  );

  const occupied = Boolean(selectedServerId && activeServerIds.has(selectedServerId));
  const mayCreate = Boolean(
    tunnels.isSuccess &&
      instances.isSuccess &&
      selectedServer &&
      selectedInstance?.status === "running" &&
      !selectedInstance.requiresReauthorization &&
      !occupied,
  );
  useAutomationOpener("tunnel.create", openCreate, mayCreate);

  // 删除是危险动作：创建后必须确认，Worker 才会真正清理隧道、运行历史与探针记录。
  const remove = useMutation({
    mutationFn: async () => {
      if (!pendingDelete) throw new Error(t("servers.deleteMissing"));
      const target = pendingDelete;
      await operation.submit({
        action: "delete_frp_tunnel",
        targetKind: "frp_tunnel",
        targetId: target.id,
        label: t("tunnels.deleteActionLabel", { name: target.name }),
        create: async (requestKey) => toOperationRun(await deleteTunnel(target.id, requestKey)),
      });
    },
    onSuccess: async () => {
      setPendingDelete(null);
      void navigate({ search: (current) => ({ ...current, tunnelId: undefined }) });
      await queryClient.invalidateQueries({ queryKey: ["tunnels"] });
      notify.open({ title: t("tunnels.deleteSuccess"), tone: "success" });
    },
  });

  const serverTunnels = tunnelsForServer(tunnels.data?.items ?? [], selectedServerId);
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["tunnels"] });
    if (selectedTunnel) {
      await queryClient.invalidateQueries({ queryKey: ["tunnel-detail", selectedTunnel.id] });
      await queryClient.invalidateQueries({ queryKey: ["tunnel-runs", selectedTunnel.id] });
    }
  };

  return (
    <div className="ops-tunnel-workspace">
      {tunnels.isError || servers.isError || instances.isError ? (
        <RequestErrorNotice
          title={t("pluginWorkspace.loadFailed")}
          message={errorMessage(tunnels.error ?? servers.error ?? instances.error)}
        />
      ) : null}

      {selectedServer ? (
        <div className="ops-tunnel-canvas">
          <ServerInstanceCard
            kind="frps"
            server={selectedServer}
            instance={selectedInstance}
            docker={metrics?.docker}
            loading={!instances.isSuccess}
          />
          {selectedInstance ? (
            <>
              <TunnelGrid
                key={selectedServerId}
                tunnels={serverTunnels}
                loading={tunnels.isLoading}
                loaded={tunnels.isSuccess}
                canCreate={mayCreate}
                occupied={occupied}
                onCreate={openCreate}
                selectedId={selectedTunnel?.id}
                onSelect={(tunnel) =>
                  void navigate({
                    search: (current) => ({
                      ...current,
                      pluginId: "iquops-frps",
                      tab: "tunnels",
                      serverId: tunnel.serverId,
                      tunnelId: tunnel.id,
                    }),
                  })
                }
              />
              {selectedTunnel ? (
                <TunnelDetail
                  key={selectedTunnel.id}
                  onChanged={() => void invalidate()}
                  onDelete={() => setPendingDelete(selectedTunnel)}
                  onEdit={() => setEditingTunnel(selectedTunnel)}
                  server={serverMap.get(selectedTunnel.serverId)}
                  gateway={serverMap.get(selectedTunnel.gatewayServerId || selectedTunnel.serverId)}
                  tunnel={selectedTunnel}
                />
              ) : null}
            </>
          ) : null}
        </div>
      ) : servers.isLoading ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : (
        <IqujiEmptyState title={t("tunnels.noServerTitle")} body={t("tunnels.noServerBody")} />
      )}

      <IqujiConfirmDialog
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLabel={t("common.delete")}
        confirmLoading={remove.isPending}
        description={
          pendingDelete ? t("tunnels.deleteDesc", { name: pendingDelete.name }) : undefined
        }
        onConfirm={() => remove.mutate()}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        open={pendingDelete !== null}
        title={t("tunnels.deleteTitle")}
      />

      <TunnelDialog
        activeServerIds={activeServerIds}
        initialServerId={selectedServer?.id}
        onOpenChange={(open) => {
          if (!open) {
            setDialogOpen(false);
            setEditingTunnel(null);
          }
        }}
        onSaved={(tunnelId, savedServerId) => {
          if (tunnelId) {
            void navigate({
              search: (current) => ({
                ...current,
                pluginId: "iquops-frps",
                tab: "tunnels",
                serverId: savedServerId ?? selectedServer?.id,
                tunnelId,
              }),
            });
          }
          void invalidate();
          void queryClient.invalidateQueries({ queryKey: ["tunnels"] });
        }}
        open={dialogOpen || editingTunnel !== null}
        servers={servers.data?.items ?? []}
        tunnel={editingTunnel}
      />
    </div>
  );
}
