import { IqujiButton, IqujiDropdownMenu, IqujiIconButton } from "@iquji-community/web-component";
import type { Deployment } from "@/contracts/deployments";
import type { ProjectWorkspace } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";

export type PluginProjectSelection = {
  projectId: string;
  applicationId?: string;
  deploymentId?: string;
  serviceSlotKey?: string;
  section?: string;
};

export type PluginResourceEntry = { id: string; label: string; detail: string };

export function pluginDeploymentEntries(
  deployment: Deployment,
  workspace: ProjectWorkspace | undefined,
): PluginResourceEntry[] {
  const config = workspace?.applicationDeploymentConfigs?.find(
    (item) => item.applicationId === deployment.id,
  );
  return (config?.services ?? []).map((service) => ({
    id: service.slotKey,
    label: service.serviceName,
    detail: workspace?.servers?.find((server) => server.id === service.serverId)?.name ?? "",
  }));
}

// 左栏在部署层结束，避免把应用的每个运行服务都重复列为导航项。
export function PluginDeploymentResources({
  pluginId,
  deployment,
  selectedDeploymentId,
  onSelect,
  onRename,
  onDelete,
  actionsDisabled = false,
}: {
  pluginId: string;
  deployment: Deployment;
  selectedDeploymentId?: string;
  onSelect: (target: PluginProjectSelection) => void;
  onRename?: (deployment: Deployment) => void;
  onDelete?: (deployment: Deployment) => void;
  actionsDisabled?: boolean;
}) {
  const { t } = useI18n();
  const selected = selectedDeploymentId === deployment.id;
  const target = {
    projectId: deployment.projectId,
    applicationId: deployment.applicationId,
    deploymentId: deployment.id,
    section: "source",
  };
  return (
    <div className="ops-plugin-resource-group">
      <div className="ops-plugin-project-row">
        <IqujiButton
          type="button"
          variant="ghost"
          className="ops-plugin-deployment-row"
          data-active={selected || undefined}
          aria-current={selected ? "page" : undefined}
          data-ops-guide-object={deployment.id}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(target);
          }}
        >
          <IqujiIcon decorative name="rocket" size={15} />
          <span title={deployment.name}>{deployment.name}</span>
        </IqujiButton>
        {onRename || onDelete ? (
          <IqujiDropdownMenu
            ariaLabel={t("apps.manage")}
            trigger={
              <IqujiIconButton
                compact
                variant="ghost"
                label={t("apps.manage")}
                icon={<IqujiIcon decorative name="more" size={14} />}
              />
            }
            items={[
              ...(onRename
                ? [
                    {
                      key: "rename",
                      label: t("deploymentSetup.renameContainer"),
                      icon: <IqujiIcon decorative name="pencil" size={16} />,
                      disabled: actionsDisabled,
                      onSelect: () => onRename(deployment),
                    },
                  ]
                : []),
              ...(onDelete
                ? [
                    { kind: "separator" as const, key: "danger-separator" },
                    {
                      key: "delete-config",
                      label: t("apps.deleteConfig"),
                      icon: <IqujiIcon decorative name="trash" size={16} />,
                      tone: "danger" as const,
                      disabled: actionsDisabled,
                      onSelect: () => onDelete(deployment),
                    },
                  ]
                : []),
            ]}
          />
        ) : null}
        <OperationActivityDot scope={{ applicationId: deployment.id, pluginId }} interactive />
      </div>
    </div>
  );
}
