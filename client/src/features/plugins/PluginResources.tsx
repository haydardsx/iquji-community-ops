import {
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";
import { PluginDomainResources } from "./PluginDomainResources";
import { PluginProjectResources } from "./PluginProjectResources";

export function PluginResources({
  pluginId,
  projectId,
  applicationId,
  deploymentId,
  routeId,
  serviceSlotKey,
  serverId,
  domainId,
  onSelect,
}: {
  pluginId: string;
  projectId?: string;
  applicationId?: string;
  deploymentId?: string;
  routeId?: string;
  serviceSlotKey?: string;
  serverId?: string;
  domainId?: string;
  onSelect: (target: {
    projectId?: string;
    applicationId?: string;
    deploymentId?: string;
    routeId?: string;
    serviceSlotKey?: string;
    section?: string;
    serverId?: string;
    domainId?: string;
  }) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const projectList = pluginId === "iquops-tinyslb" || pluginId === "iquops-deploy";
  const domains = pluginId === "iquops-cert";
  const servers = useQuery({
    queryKey: ["servers"],
    queryFn: fetchServers,
    enabled: !projectList && !domains,
  });
  if (projectList)
    return (
      <PluginProjectResources
        pluginId={pluginId}
        projectId={projectId}
        applicationId={applicationId}
        deploymentId={deploymentId}
        routeId={routeId}
        serviceSlotKey={serviceSlotKey}
        onSelect={onSelect}
      />
    );
  if (domains)
    return (
      <PluginDomainResources selectedId={domainId} onSelect={(id) => onSelect({ domainId: id })} />
    );
  const source = servers;
  const rows = (source.data?.items ?? []).filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selectedId = serverId;
  return (
    <ScopeMasterPanel
      title={t("nav.servers")}
      count={rows.length}
      search={
        <IqujiInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("pluginWorkspace.searchResources")}
          aria-label={t("pluginWorkspace.searchResources")}
        />
      }
    >
      {source.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {source.error ? (
        <RequestErrorNotice
          title={t("pluginWorkspace.loadFailed")}
          message={errorMessage(source.error, t)}
        />
      ) : null}
      {!source.isPending && !rows.length ? <IqujiEmptyState title={t("common.noData")} /> : null}
      {rows.map((item) => (
        <div key={item.id} className="ops-plugin-server-resource">
          <IqujiButton
            variant="ghost"
            className="ops-plugin-server-resource__button"
            aria-pressed={item.id === selectedId}
            onClick={() => onSelect({ serverId: item.id })}
          >
            <IqujiIcon decorative name="server" size={16} />
            <span>
              <strong>{item.name}</strong>
              <small>{item.publicHost}</small>
            </span>
          </IqujiButton>
          <span className="ops-plugin-server-resource__activity">
            <OperationActivityDot scope={{ serverId: item.id, pluginId }} interactive />
          </span>
        </div>
      ))}
    </ScopeMasterPanel>
  );
}
