import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { PluginInstance } from "@/contracts/plugins";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { fetchPluginPackages, pluginQueryKey } from "./api";
import { PluginInstances } from "./PluginInstances";
import {
  needsPluginAuthorization,
  pluginInstancePresentation,
} from "./plugin-instance-presentation";
import { ServerInstanceActions } from "./ServerInstanceActions";
import "./server-instance-card.css";

const cards = {
  gateway: {
    pluginId: "iquops-tinyslb",
    icon: "globe",
    action: "gatewayWorkspace.installInstance",
  },
  frps: {
    pluginId: "iquops-frps",
    icon: "network",
    action: "tunnels.installInstance",
  },
  certificate: {
    icon: "shield",
    pluginId: "iquops-cert",
    action: "certificateWorkspace.installInstance",
  },
  health: {
    pluginId: "iquops-health",
    icon: "activity",
    action: "pluginPurpose.enableMonitoring",
  },
} as const;

/** 实例维护与安装引导都限定在当前服务器。 */
export function ServerInstanceCard({
  server,
  instance,
  kind,
  docker,
  loading = false,
  children,
  heading: customHeading,
  headerActions,
}: {
  server: Server;
  instance?: PluginInstance;
  kind: keyof typeof cards;
  docker?: boolean;
  loading?: boolean;
  children?: ReactNode;
  heading?: ReactNode;
  headerActions?: ReactNode;
}) {
  const { t } = useI18n();
  const { pluginId, icon, action } = cards[kind];
  const status =
    instance &&
    (kind === "frps"
      ? needsPluginAuthorization(instance)
        ? { label: "pluginWorkspace.reauthorize" as const, tone: "warning" as const }
        : {
            label: `plugins.status.${instance.status}` as const,
            tone:
              instance.status === "running"
                ? ("success" as const)
                : instance.status === "failed"
                  ? ("danger" as const)
                  : ("neutral" as const),
          }
      : pluginInstancePresentation(
          instance,
          server.health?.metrics as ServerRuntimeMetrics | undefined,
        ));
  const heading = customHeading ?? (
    <div className="ops-server-instance__name">
      <OpsIcon decorative name={icon} size={19} />
      <h2>{server.name}</h2>
      <IqujiBadge tone={status?.tone ?? "neutral"}>
        {t(loading ? "common.loading" : (status?.label ?? "pluginRuntime.notInstalled"))}
      </IqujiBadge>
    </div>
  );
  return (
    <section
      className="ops-server-instance"
      data-ops-guide-section={`${kind}-instance`}
      data-ops-guide-action="plugin.install-list"
    >
      <ServerInstanceToolbar
        key={server.id}
        serverId={server.id}
        instance={instance}
        pluginId={pluginId}
        heading={heading}
        loading={loading}
        needsDocker={docker === false}
        installLabel={t(action)}
        headingActions={headerActions}
        showConfigure={kind === "gateway" || kind === "certificate"}
      />
      {kind !== "health" ? (
        <dl>
          <div>
            <dt>{t("pluginRuntime.publicHost")}</dt>
            <dd>{server.publicHost || "—"}</dd>
          </div>
          <div>
            <dt>
              {t(
                instance
                  ? "pluginRuntime.version"
                  : kind === "gateway"
                    ? "gatewayWorkspace.driver"
                    : "pluginInfrastructure.instance",
              )}
            </dt>
            <dd>
              {instance
                ? instance.version
                  ? `v${instance.version}`
                  : "—"
                : kind === "gateway"
                  ? "Traefik"
                  : kind === "frps"
                    ? "FRPS"
                    : t("pluginPurpose.certificate")}
            </dd>
          </div>
          <div>
            <dt>{t("pluginRuntime.runtime")}</dt>
            <dd>
              {t(
                docker === true
                  ? "pluginRuntime.dockerReady"
                  : docker === false
                    ? "pluginRuntime.dockerNeeded"
                    : "pluginRuntime.environmentUnknown",
              )}
            </dd>
          </div>
        </dl>
      ) : null}
      {children}
    </section>
  );
}

/** 宿主提供标题与安装前置条件，实例操作和目标引导共用同一工具栏。 */
export function ServerInstanceToolbar({
  serverId,
  pluginId,
  instance,
  heading,
  installLabel,
  needsDocker = false,
  loading = false,
  headingActions,
  showConfigure = true,
}: {
  serverId: string;
  pluginId: string;
  instance?: PluginInstance;
  heading: ReactNode;
  installLabel: string;
  needsDocker?: boolean;
  loading?: boolean;
  headingActions?: ReactNode;
  showConfigure?: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const packages = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const [packageId, setPackageId] = useState("");
  const [installing, setInstalling] = useState(false);
  const ready = !loading && packages.isSuccess && !installing;
  useAutomationScope(
    "plugin-install",
    pluginId,
    "install",
    undefined,
    {
      package: {
        value: packageId,
        run: (id) => {
          if (
            !ready ||
            !packages.data?.items.some((pkg) => pkg.id === id && pkg.manifest.id === pluginId) ||
            (instance && (!instance.canRetryInstall || instance.packageId !== id))
          )
            throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
          setPackageId(id);
        },
      },
    },
    { ready, instanceId: instance?.id ?? "", section: "instance", purpose: "instance" },
  );
  return (
    <div data-ops-guide-object={serverId}>
      {instance ? (
        <PluginInstances
          key={instance.id}
          pluginId={pluginId}
          serverId={serverId}
          instanceId={instance.id}
          fixedServer
          compactHeader
          heading={heading}
          showConfigure={showConfigure}
          toolbarActions={headingActions}
        />
      ) : (
        <header
          className="ops-plugin-instance-detail__toolbar"
          data-ops-guide-action="plugin.instances"
        >
          {heading}
          {headingActions}
          <IqujiButton
            compact
            disabled={loading}
            variant="primary"
            onClick={() => {
              if (needsDocker) {
                void navigate({
                  to: "/servers",
                  search: { serverId, tab: "runtime", resource: "docker" },
                });
              } else setInstalling(true);
            }}
            data-ops-guide-action={needsDocker ? "plugin.environment" : "plugin.install"}
          >
            {needsDocker ? t("pluginPurpose.checkEnvironment") : installLabel}
          </IqujiButton>
        </header>
      )}
      {installing ? (
        <ServerInstanceActions
          pluginId={pluginId}
          serverId={serverId}
          packageId={packageId}
          open
          onClose={() => {
            setInstalling(false);
            setPackageId("");
          }}
        />
      ) : null}
    </div>
  );
}
