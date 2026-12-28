import {
  IqujiButton,
  IqujiDiagnosticBanner,
  IqujiEmptyState,
  IqujiLoadingState,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog, IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { windowRequest } from "@/shared/desktop/automation-window-api";
import { isTauriDesktop } from "@/shared/desktop/external-url";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import type { Client, Permission, Rule, Summary } from "./automation-permissions";
import { McpClientCards } from "./McpClientCards";
import { McpClientDrawer } from "./McpClientDrawer";
import { McpConfigDialog } from "./McpConfigDialog";
import { SettingsPageTitle } from "./SettingsPageTitle";
import "./automation-settings.css";

type ClientSummary = Summary & { binary?: string };

export function McpClientEmptyState({ onCreate }: { onCreate: () => void }) {
  const { t } = useI18n();
  return (
    <IqujiEmptyState
      action={
        <IqujiButton
          iconStart={<IqujiIcon decorative name="plus" size={14} strokeWidth={2} />}
          onClick={onCreate}
          variant="primary"
        >
          {t("automation.newClient")}
        </IqujiButton>
      }
      body={t("automation.emptyBody")}
      icon={<IqujiIcon decorative name="sliders-horizontal" size={28} />}
      title={t("automation.emptyTitle")}
    />
  );
}

/**
 * 设置 → MCP 设置：客户端列表主视图（配置在抽屉、令牌与撤销在弹窗中完成）
 */
export function AutomationSettings() {
  const { t } = useI18n();
  const notification = useIqujiNotification();
  const desktop = isTauriDesktop();
  const [data, setData] = useState<ClientSummary>();
  const [loading, setLoading] = useState(desktop);
  const [loadError, setLoadError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [createdConfig, setCreatedConfig] = useState<{ name: string; config: unknown } | null>(
    null,
  );
  const [pendingRevoke, setPendingRevoke] = useState<Client | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadClients = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setLoadError("");
    return windowRequest<ClientSummary>("clients", {}, signal)
      .then((summary) => {
        setData(summary);
      })
      .catch((e) => {
        if (!signal?.aborted) setLoadError(errorMessage(e));
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!desktop) return;
    const controller = new AbortController();
    void loadClients(controller.signal);
    return () => controller.abort();
  }, [desktop, loadClients]);

  const openCreate = () => {
    setEditingClient(null);
    setSaveError("");
    setDrawerOpen(true);
  };

  const openEdit = (client: Client) => {
    setEditingClient(client);
    setSaveError("");
    setDrawerOpen(true);
  };

  const handleSave = async (payload: {
    id?: string;
    name: string;
    permissions: Permission[];
    rules: Rule[];
  }) => {
    if (!data) return;
    setSaving(true);
    setSaveError("");
    try {
      const clients = [...data.clients];
      if (payload.id) {
        const response = await windowRequest<{ client: Client }>("update", payload);
        const index = clients.findIndex((item) => item.id === payload.id);
        if (index >= 0) clients[index] = response.client;
        setData({ ...data, clients });
        setDrawerOpen(false);
        notification.open({ title: t("common.allSaved"), tone: "success" });
      } else {
        const response = await windowRequest<{ client: Client; config: unknown }>("grant", {
          name: payload.name,
          permissions: payload.permissions,
          rules: payload.rules,
        });
        clients.push(response.client);
        setData({ ...data, clients });
        setDrawerOpen(false);
        setCreatedConfig({ name: response.client.name, config: response.config });
      }
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    if (!pendingRevoke || !data) return;
    setRevoking(true);
    try {
      await windowRequest("revoke", { id: pendingRevoke.id });
      const clients = data.clients.filter((item) => item.id !== pendingRevoke.id);
      setData({ ...data, clients });
      if (editingClient?.id === pendingRevoke.id) {
        setDrawerOpen(false);
        setEditingClient(null);
      }
      setPendingRevoke(null);
      notification.open({ title: t("common.opCompleted"), tone: "success" });
    } catch (e) {
      notification.open({
        title: t("common.opFailed"),
        description: errorMessage(e),
        tone: "danger",
        duration: 0,
      });
    } finally {
      setRevoking(false);
    }
  };

  const commands = data?.commands ?? [];
  const clients = data?.clients ?? [];

  if (!desktop) {
    return (
      <IqujiSettingsContent
        className="ops-settings-reference ops-mcp-settings"
        description={t("automation.intro")}
        title={
          <SettingsPageTitle
            root={t("settings.breadcrumbRoot")}
            group={t("settings.breadcrumbIntegrations")}
            page={t("settings.breadcrumbMcp")}
            title={t("automation.title")}
          />
        }
      >
        <IqujiEmptyState
          body={t("automation.desktop")}
          icon={<IqujiIcon decorative name="monitor" size={28} />}
          title={t("automation.desktopTitle")}
        />
      </IqujiSettingsContent>
    );
  }

  return (
    <IqujiSettingsContent
      className="ops-settings-reference ops-mcp-settings"
      actions={
        clients.length > 0 ? (
          <IqujiButton
            compact
            disabled={!data || loading}
            iconStart={<IqujiIcon decorative name="plus" size={14} strokeWidth={2} />}
            onClick={openCreate}
            variant="primary"
          >
            {t("automation.newClient")}
          </IqujiButton>
        ) : undefined
      }
      description={clients.length > 0 ? t("automation.intro") : undefined}
      title={
        <SettingsPageTitle
          root={t("settings.breadcrumbRoot")}
          group={t("settings.breadcrumbIntegrations")}
          page={t("settings.breadcrumbMcp")}
          title={t("automation.title")}
        />
      }
    >
      {loadError ? (
        <IqujiDiagnosticBanner
          action={
            <IqujiButton compact onClick={() => void loadClients()} variant="secondary">
              {t("common.retry")}
            </IqujiButton>
          }
          title={loadError}
          tone="danger"
        />
      ) : null}

      {loading && !data ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : clients.length === 0 && !loadError ? (
        <McpClientEmptyState onCreate={openCreate} />
      ) : data ? (
        <McpClientCards
          clients={clients}
          commands={commands}
          binary={data.binary}
          onEdit={openEdit}
          onRevoke={setPendingRevoke}
        />
      ) : null}

      <McpClientDrawer
        busy={saving}
        client={editingClient}
        commands={commands}
        error={saveError}
        key={editingClient?.id ?? (drawerOpen ? "new" : "closed")}
        onClose={() => {
          if (!saving) setDrawerOpen(false);
        }}
        onSave={handleSave}
        open={drawerOpen}
      />

      <McpConfigDialog
        clientName={createdConfig?.name ?? ""}
        config={createdConfig?.config ?? null}
        onClose={() => setCreatedConfig(null)}
      />

      <IqujiConfirmDialog
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLabel={t("automation.revoke")}
        confirmLoading={revoking}
        description={t("automation.revokeConfirmDesc", { name: pendingRevoke?.name ?? "" })}
        onConfirm={() => void handleRevoke()}
        onOpenChange={(open) => {
          if (!open && !revoking) setPendingRevoke(null);
        }}
        open={pendingRevoke !== null}
        title={t("automation.revokeConfirmTitle")}
      />
    </IqujiSettingsContent>
  );
}
