import {
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchServerAssets } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ScopeMasterPanel } from "@/shared/ui/ScopeMasterPanel";

export function PluginResources({
  pluginId,
  serverId,
  autoSelect,
  onSelect,
}: {
  pluginId: string;
  serverId?: string;
  autoSelect: boolean;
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
  const source = useQuery({
    queryKey: ["servers", "assets"],
    queryFn: fetchServerAssets,
  });
  const rows = (source.data?.items ?? []).filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const first = source.data?.items[0]?.id;
  useEffect(() => {
    if (autoSelect && !serverId && !source.error && first) onSelect({ serverId: first });
  }, [autoSelect, onSelect, first, serverId, source.error]);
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
