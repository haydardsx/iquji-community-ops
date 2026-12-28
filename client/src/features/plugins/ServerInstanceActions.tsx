import { IqujiEmptyState, IqujiLoadingState } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { fetchServers } from "@/features/servers/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances, fetchPluginPackages, pluginQueryKey } from "./api";
import { PluginInstances } from "./PluginInstances";
import { resolvePluginTarget } from "./plugin-purpose";

/** 仅打开指定服务器的安装或配置表单，目标失效时阻止操作。 */
export function ServerInstanceActions({
  pluginId,
  serverId,
  instanceId,
  packageId,
  open,
  onClose,
}: {
  pluginId: string;
  serverId: string;
  instanceId?: string;
  packageId?: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchServers });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const packages = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  if (!open) return null;
  const server = servers.data?.items.find((item) => item.id === serverId);
  const { instance, mismatch } = resolvePluginTarget(
    instances.data?.items ?? [],
    pluginId,
    serverId,
    instanceId,
  );
  const error = servers.error ?? instances.error ?? packages.error;
  const loading = servers.isPending || instances.isPending || packages.isPending;
  const available = packages.data?.items.some(
    (pkg) => pkg.manifest.id === pluginId && (!packageId || pkg.id === packageId),
  );
  if (error || loading || !server || mismatch || !available) {
    return (
      <FormDialog
        open
        onOpenChange={(value) => {
          if (!value) onClose();
        }}
        title={t("pluginInfrastructure.instance")}
        description={server?.name}
        closeLabel={t("common.close")}
        layout="compact"
      >
        {error ? (
          <RequestErrorNotice
            title={t("pluginRuntime.loadFailed")}
            message={errorMessage(error, t)}
          />
        ) : loading ? (
          <IqujiLoadingState label={t("common.loading")} />
        ) : (
          <IqujiEmptyState title={t("pluginPurpose.targetMissing")} />
        )}
      </FormDialog>
    );
  }
  return (
    <PluginInstances
      mode="install"
      fixedServer
      pluginId={pluginId}
      serverId={serverId}
      installServerId={serverId}
      installPackageId={packageId}
      installDriver={pluginId === "iquops-tinyslb" ? "traefik" : undefined}
      configureInstanceId={instance?.id}
      onInstallClosed={onClose}
    />
  );
}
