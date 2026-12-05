import {
  IqujiBadge,
  IqujiEmptyState,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginFrontend, fetchPluginInstances, pluginQueryKey } from "./api";
import { PluginExtension } from "./PluginExtension";
export function ExternalPluginWorkspace({
  pluginId,
  instanceId,
  serverId,
  onSelect,
}: {
  pluginId: string;
  instanceId?: string;
  serverId?: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const matching = (instances.data?.items ?? []).filter(
    (item) => item.pluginId === pluginId && (!serverId || item.serverId === serverId),
  );
  const selected = instanceId ? matching.find((item) => item.id === instanceId) : matching[0];
  const frontend = useQuery({
    queryKey: [...pluginQueryKey, "frontend", selected?.id],
    queryFn: () => fetchPluginFrontend(selected?.id ?? ""),
    enabled: Boolean(selected),
  });
  if (instances.isPending) return <IqujiLoadingState label={t("common.loading")} />;
  if (instances.isError)
    return (
      <RequestErrorNotice
        title={t("pluginWorkspace.loadFailed")}
        message={errorMessage(instances.error, t)}
      />
    );
  if (!matching.length && !instanceId)
    return (
      <IqujiEmptyState
        title={t("pluginWorkspace.noInstance")}
        body={t("pluginWorkspace.noInstanceBody")}
      />
    );
  return (
    <section className="ops-plugin-extension-page">
      <header className="ops-plugin-page-header">
        <div>
          <h1>{frontend.data?.manifest.name || pluginId}</h1>
          {selected ? <IqujiBadge>{selected.version}</IqujiBadge> : null}
        </div>
        <IqujiSelect
          aria-label={t("pluginWorkspace.chooseInstance")}
          value={selected?.id ?? null}
          options={matching.map((item) => ({
            value: item.id,
            label:
              servers.data?.items.find((server) => server.id === item.serverId)?.name ??
              item.serverId,
          }))}
          onValueChange={(value) => {
            if (value) onSelect(value);
          }}
        />
      </header>
      {!selected ? (
        <IqujiEmptyState
          title={t("pluginWorkspace.instanceUnavailable")}
          body={t("pluginWorkspace.instanceUnavailableBody")}
        />
      ) : frontend.isPending ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : frontend.isError ? (
        <RequestErrorNotice
          title={t("pluginWorkspace.loadFailed")}
          message={errorMessage(frontend.error, t)}
        />
      ) : frontend.data ? (
        <PluginExtension key={frontend.data.instance.id} frontend={frontend.data} />
      ) : null}
    </section>
  );
}
