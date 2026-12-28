import { IqujiDropdownMenu, IqujiIconButton } from "@iquji-community/web-component";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Deployment } from "@/contracts/deployments";
import type { ProjectWorkspace, Server } from "@/contracts/types";
import { fetchServers } from "@/features/servers/api";
import { deploymentDisplayName } from "@/features/servers/tabs/DeploymentCandidateRow";
import {
  type DeploymentOwnership,
  deploymentInventory,
  deploymentOwnership,
  unmanagedDeployments,
} from "@/features/servers/tabs/deployment-inventory";
import { ServerDeploymentDiscovery } from "@/features/servers/tabs/ServerDeploymentDiscovery";
import { useAutomationOpener } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import { resolvePluginTarget } from "./plugin-purpose";

type Target = { server: Server; canAdopt: boolean; instanceId: string };
export type DiscoverySelection = { serverId: string; deploymentId?: string };

export function useDiscoveredDeployments(
  pluginId: string,
  deployments: Deployment[] | undefined,
  workspaces: ProjectWorkspace[] | undefined,
  search: string,
) {
  const { t } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const targets = (servers.isSuccess && instances.isSuccess ? servers.data.items : []).flatMap(
    (server) => {
      const { instance } = resolvePluginTarget(instances.data?.items ?? [], pluginId, server.id);
      if (instance?.status !== "running" || instance.requiresReauthorization) return [];
      return [
        {
          server,
          canAdopt: instance.permissions.includes("deployment-adopt"),
          instanceId: instance.id,
        },
      ];
    },
  );
  // 侧栏只读最近一次盘点，主动扫描仍须在指定服务器的清单中发起。
  const inventories = useQueries({
    queries: targets.map(({ server }) => ({
      ...deploymentInventory(server),
      staleTime: 30_000,
      retry: false,
    })),
  });
  const items: { serverId: string; deploymentId: string; name: string; detail: string }[] = [];
  const ownership = deploymentOwnership(deployments, workspaces);
  if (!ownership) return { targets, items, ownership };
  const seen = new Set<string>();
  for (const [index, { server }] of targets.entries()) {
    const inventory = inventories[index];
    if (!server.sshHostFingerprint || !inventory.isSuccess || inventory.data.status !== "complete")
      continue;
    for (const candidate of unmanagedDeployments(inventory.data.applications ?? [], ownership)) {
      const deploymentId = candidate.applicationId;
      const name = deploymentDisplayName(candidate, t);
      const detail = [candidate.projectName, server.name].filter(Boolean).join(" · ");
      const text = [
        name,
        detail,
        ...(candidate.services?.map((item) => item.serviceName) ?? []),
      ].join(" ");
      if (!text.toLowerCase().includes(search) || seen.has(deploymentId)) continue;
      seen.add(deploymentId);
      items.push({ serverId: server.id, deploymentId, name, detail });
    }
  }
  return { targets, items, ownership };
}

function ServerOpener({ id, open }: { id: string; open: () => void }) {
  useAutomationOpener(`server.deployments/${id}`, open);
  return null;
}

export function ServerDeploymentMenu({
  targets,
  select,
}: {
  targets: Target[];
  select: (value: DiscoverySelection) => void;
}) {
  const { t } = useI18n();
  if (!targets.length) return null;
  return (
    <IqujiDropdownMenu
      ariaLabel={t("servers.discovery")}
      trigger={
        <IqujiIconButton
          compact
          variant="ghost"
          label={t("servers.discovery")}
          icon={<OpsIcon decorative name="radar" size={16} />}
        />
      }
      items={targets.map(({ server }) => ({
        key: server.id,
        label: server.name,
        icon: <OpsIcon decorative name="server" size={16} />,
        onSelect: () => select({ serverId: server.id }),
      }))}
    />
  );
}

// 窄窗口收起侧栏后保留按服务器定位的引导入口和已打开的清单。
export function ServerDeploymentPanel({
  targets,
  pluginId,
  selection,
  select,
  ownership,
}: {
  targets: Target[];
  pluginId: string;
  selection?: DiscoverySelection;
  select: (value?: DiscoverySelection) => void;
  ownership: DeploymentOwnership | undefined;
}) {
  const client = useQueryClient();
  const current = targets.find(({ server }) => server.id === selection?.serverId);
  if (!targets.length) return null;
  return (
    <>
      {targets.map(({ server }) => (
        <ServerOpener key={server.id} id={server.id} open={() => select({ serverId: server.id })} />
      ))}
      {current && (
        <ServerDeploymentDiscovery
          key={current.instanceId}
          pluginId={pluginId}
          server={current.server}
          selectedId={selection?.deploymentId}
          canAdopt={current.canAdopt}
          ownership={ownership}
          onClose={() => select()}
          onChanged={() => {
            for (const key of [
              "server-deployments",
              "deployments",
              "projects",
              "project-applications",
              "project-workspace",
            ])
              void client.invalidateQueries({ queryKey: [key] });
          }}
        />
      )}
    </>
  );
}
