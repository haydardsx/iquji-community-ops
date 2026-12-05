import { IqujiButton } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import type { Deployment } from "@/contracts/deployments";
import type { ProjectWorkspace } from "@/contracts/types";
import { OperationActivityDot } from "@/shared/operations/activity";

export type PluginProjectSelection = {
  projectId: string;
  applicationId?: string;
  deploymentId?: string;
  routeId?: string;
  serviceSlotKey?: string;
  section?: string;
};

export type PluginResourceEntry = { id: string; label: string; detail: string };

export function pluginDeploymentEntries(
  pluginId: string,
  deployment: Deployment,
  workspace: ProjectWorkspace | undefined,
  noDomainLabel: string,
): PluginResourceEntry[] {
  if (pluginId === "iquops-tinyslb")
    return (workspace?.routes ?? [])
      .filter((route) => route.applicationId === deployment.id)
      .map((route) => {
        const paths = route.rules.map((rule) => rule.path.trim()).filter(Boolean);
        return {
          id: route.id,
          label: route.domains.map((domain) => domain.name).join(", ") || noDomainLabel,
          detail: paths.every((path) => path === "/") ? "" : paths.join(", "),
        };
      });
  const config = workspace?.applicationDeploymentConfigs?.find(
    (item) => item.applicationId === deployment.id,
  );
  return (config?.swarmRuntime?.services ?? []).map((service) => ({
    id: service.slotKey,
    label: service.slotKey,
    detail: service.serviceName,
  }));
}

// 入口和槽位始终携带实际部署身份，多部署不会把同名资源指向错误目标。
export function PluginDeploymentResources({
  pluginId,
  deployment,
  showDeployment,
  selectedDeploymentId,
  routeId,
  serviceSlotKey,
  entries,
  onSelect,
}: {
  pluginId: string;
  deployment: Deployment;
  showDeployment: boolean;
  selectedDeploymentId?: string;
  routeId?: string;
  serviceSlotKey?: string;
  entries: PluginResourceEntry[];
  onSelect: (target: PluginProjectSelection) => void;
}) {
  const gateway = pluginId === "iquops-tinyslb";
  const selected = selectedDeploymentId === deployment.id;
  const target = {
    projectId: deployment.projectId,
    applicationId: deployment.applicationId,
    deploymentId: deployment.id,
    section: gateway ? "applications" : "runtime",
  };
  return (
    <div className="ops-plugin-resource-group">
      {showDeployment || !entries.length ? (
        <div className="ops-plugin-project-row">
          <IqujiButton
            variant="ghost"
            className="ops-plugin-deployment-row"
            data-active={(selected && !routeId && !serviceSlotKey) || undefined}
            data-ops-guide-object={deployment.id}
            onClick={() => onSelect(target)}
          >
            <IqujiIcon decorative name={gateway ? "network" : "rocket"} size={15} />
            <span title={deployment.name}>{deployment.name}</span>
          </IqujiButton>
          <OperationActivityDot scope={{ applicationId: deployment.id, pluginId }} interactive />
        </div>
      ) : null}
      {entries.map((entry) => {
        const active = selected && (gateway ? routeId === entry.id : serviceSlotKey === entry.id);
        return (
          <div key={entry.id} className="ops-plugin-project-row">
            <IqujiButton
              variant="ghost"
              className="ops-plugin-resource-row"
              data-active={active || undefined}
              aria-current={active ? "page" : undefined}
              data-ops-guide-object={gateway ? entry.id : undefined}
              data-ops-guide-service-slot={!gateway ? entry.id : undefined}
              onClick={() =>
                onSelect({
                  ...target,
                  ...(gateway ? { routeId: entry.id } : { serviceSlotKey: entry.id }),
                })
              }
            >
              <IqujiIcon decorative name={gateway ? "globe" : "container"} size={16} />
              <span className="ops-plugin-resource-copy">
                <span title={entry.label}>{entry.label}</span>
                {entry.detail ? <small title={entry.detail}>{entry.detail}</small> : null}
              </span>
            </IqujiButton>
            {gateway ? (
              <OperationActivityDot
                scope={{ targetKind: "route", targetId: entry.id, pluginId }}
                interactive
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
