import { IqujiBadge, IqujiButton, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ServerRuntimeMetrics } from "@/contracts/types";
import { fetchPluginInstances, pluginQueryKey } from "@/features/plugins/api";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import { pluginInstancePresentation } from "@/features/plugins/plugin-instance-presentation";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SurfacePanel } from "@/shared/ui/surface-panel";

export function ServerPluginInstancesSummary({
  serverId,
  metrics,
}: {
  serverId: string;
  metrics: ServerRuntimeMetrics;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 15000,
  });
  const instances = query.data?.items.filter((item) => item.serverId === serverId) ?? [];
  return (
    <SurfacePanel title={t("sharedEnvironment.instances")}>
      {query.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}
      {query.error ? (
        <RequestErrorNotice
          title={t("pluginRuntime.loadFailed")}
          message={errorMessage(query.error, t)}
        />
      ) : null}
      {query.isSuccess && !instances.length ? (
        <p className="ops-muted">{t("sharedEnvironment.noInstances")}</p>
      ) : null}
      <div className="ops-shared-environment__summary">
        {instances.map((instance) => {
          const presentation = pluginInstancePresentation(instance, metrics);
          const name = pluginDisplayName({ id: instance.pluginId, name: instance.pluginId }, t);
          return (
            <div className="ops-shared-environment__summary-row" key={instance.id}>
              <IqujiIcon decorative name="server-cog" size={18} />
              <div className="ops-shared-environment__copy">
                <strong>
                  {name === instance.pluginId ? (
                    <RecordSnippet inline value={name} label={t("pluginCatalog.identity")} />
                  ) : (
                    name
                  )}
                </strong>
                <span>v{instance.version}</span>
              </div>
              <IqujiBadge tone={presentation.tone}>{t(presentation.label)}</IqujiBadge>
              <IqujiButton
                compact
                variant="ghost"
                aria-label={t("sharedEnvironment.viewInstance")}
                onClick={() =>
                  void navigate({
                    to: "/plugins",
                    search: {
                      pluginId: instance.pluginId,
                      serverId,
                      instanceId: instance.id,
                      drawer: "install",
                      tab: "instances",
                    },
                  })
                }
              >
                <IqujiIcon decorative name="arrow-right" size={16} />
              </IqujiButton>
            </div>
          );
        })}
      </div>
    </SurfacePanel>
  );
}
