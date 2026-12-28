import {
  IqujiBadge,
  IqujiButton,
  IqujiDropdownMenu,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Server, ServerRuntimeMetrics } from "@/contracts/types";
import { fetchSecretAssets, SECRET_ASSETS_QUERY_KEY } from "@/features/secrets/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { noteGuideFormOpen } from "@/shared/tutorial/action-guide-state";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { TerminalDrawer } from "@/shared/ui/terminal-drawer";
import { runtimeComponentPresentation } from "./runtime-presentation";
import { ServerConnectionDialog } from "./ServerConnectionDialog";
import { SharedEnvironmentPanel } from "./SharedEnvironmentPanel";
import type { EnvironmentCapability } from "./shared-environment-presentation";
import { sshCommandParts, sshConnectCommand } from "./ssh-command";
import { ServerOverviewTab } from "./tabs/ServerOverviewTab";

export function ServerDetail({
  onDelete,
  onEdit,
  server,
  onOpenRuntime,
  tab,
  resource,
}: {
  server: Server;
  onEdit: () => void;
  onDelete: () => void;
  onOpenRuntime: () => void;
  tab?: string;
  resource?: "docker" | "swarm";
}) {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const currentTab = tab === "runtime" ? "runtime" : "overview";
  useAutomationScope("servers-detail", server.id, currentTab, (value) => {
    if (value === "runtime") onOpenRuntime();
  });
  const [copied, setCopied] = useState(false);
  const [showConnection, setShowConnection] = useState(false);
  const [showTerminal, setShowTerminal] = useState(false);
  const notify = useIqujiNotification();

  const secrets = useQuery({
    queryFn: fetchSecretAssets,
    queryKey: SECRET_ASSETS_QUERY_KEY,
  });

  const metrics = (server.health?.metrics ?? {}) as ServerRuntimeMetrics;
  const initialEnvironmentResource: EnvironmentCapability | undefined =
    resource === "docker"
      ? "container.runtime"
      : resource === "swarm"
        ? "container.orchestration"
        : undefined;
  const ssh = runtimeComponentPresentation(metrics, "ssh", t);
  const relatedSecrets = (secrets.data?.items ?? []).filter((secret) =>
    server.secretAssetIds?.includes(secret.id),
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["servers"] });
    void queryClient.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY });
  };

  const handleCopyConnect = async () => {
    try {
      await navigator.clipboard.writeText(sshConnectCommand(server));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      notify.open({
        title: t("servers.copyCommand"),
        description: errorMessage(error),
        tone: "danger",
        duration: 0,
      });
    }
  };

  return (
    <div className="ops-stack ops-server-detail">
      <header className="ops-server-header">
        <div className="ops-server-header__main">
          <div className="ops-server-header__title-group">
            <h1 data-ops-guide-object={server.id} className="ops-server-header__title">
              {server.name}
            </h1>
            <div className="ops-server-header__status">
              <IqujiBadge
                className="ops-server-pill"
                tone={
                  server.status === "online" || server.status === "running" ? "success" : "neutral"
                }
              >
                {server.status
                  ? t(`state.${server.status}` as any) || server.status
                  : t("state.idle")}
              </IqujiBadge>
              <IqujiBadge className="ops-server-pill ops-server-pill--ssh" tone={ssh.tone}>
                {metrics.ssh === false ? ssh.label : `SSH ${ssh.label}`}
              </IqujiBadge>
            </div>
          </div>

          <div className="ops-server-header__actions">
            <IqujiDropdownMenu
              ariaLabel={t("servers.manageServer")}
              trigger={
                <IqujiButton
                  compact
                  variant="secondary"
                  data-ops-guide-menu="server.edit"
                  iconStart={<IqujiIcon decorative name="more" size={15} />}
                >
                  {t("common.actions")}
                </IqujiButton>
              }
              items={[
                {
                  key: "terminal",
                  label: t("terminal.server"),
                  icon: <IqujiIcon decorative name="terminal" size={16} />,
                  onSelect: () => setShowTerminal(true),
                },
                {
                  key: "connection",
                  label: t("servers.connectionProxy"),
                  icon: <IqujiIcon decorative name="network" size={16} />,
                  onSelect: () => setShowConnection(true),
                },
                {
                  key: "edit",
                  label: t("servers.editServer"),
                  icon: <IqujiIcon decorative name="pencil" size={16} />,
                  onSelect: () => {
                    noteGuideFormOpen("server.edit");
                    onEdit();
                  },
                },
                { kind: "separator", key: "danger-sep" },
                {
                  key: "delete",
                  label: t("servers.deleteServer"),
                  icon: <IqujiIcon decorative name="trash" size={16} />,
                  tone: "danger",
                  onSelect: onDelete,
                },
              ]}
            />
          </div>
        </div>

        <section className="ops-server-connect-bar" aria-label={t("servers.sshCommand")}>
          <span className="ops-server-connect-prefix" aria-hidden="true">
            <span>$</span> SSH
          </span>
          <div className="ops-server-connect-snippet">
            <code className="ops-server-connect-code">
              {sshCommandParts(server).map(({ kind, text }) => (
                <span key={kind === "option" ? text : kind} data-part={kind}>
                  {text}
                </span>
              ))}
            </code>
            {server.privateHost ? <span className="ops-muted">({server.privateHost})</span> : null}
          </div>

          <IqujiButton
            compact
            onClick={handleCopyConnect}
            variant="secondary"
            data-copied={copied || undefined}
            iconStart={<IqujiIcon decorative name={copied ? "check" : "copy"} size={14} />}
          >
            {copied ? t("common.copied") : t("servers.copyCommand")}
          </IqujiButton>
        </section>
      </header>

      <TerminalDrawer
        open={showTerminal}
        onOpenChange={setShowTerminal}
        kind="server"
        id={server.id}
        name={server.name}
      />
      {showConnection && (
        <ServerConnectionDialog
          key={server.id}
          server={server}
          onClose={() => setShowConnection(false)}
          onSaved={refresh}
        />
      )}
      {secrets.isError ? (
        <RequestErrorNotice
          title={t("servers.loadDataFailed")}
          message={errorMessage(secrets.error)}
        />
      ) : null}

      <div id="server-detail-panel" data-ops-guide-tab={tab === "runtime" ? "runtime" : "overview"}>
        {tab === "runtime" ? (
          <div className="ops-server-runtime" data-ops-guide-tab="runtime">
            <SharedEnvironmentPanel
              serverId={server.id}
              initialResource={initialEnvironmentResource}
            />
          </div>
        ) : (
          <ServerOverviewTab onChanged={refresh} secrets={relatedSecrets} server={server} />
        )}
      </div>
    </div>
  );
}
