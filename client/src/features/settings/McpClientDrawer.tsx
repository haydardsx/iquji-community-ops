import {
  IqujiButton,
  IqujiDiagnosticBanner,
  IqujiField,
  IqujiInput,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useEffect, useState } from "react";
import { limits } from "@/contracts/automation";
import { useWorkspaceUnloadGuard } from "@/shared/desktop/workspace-interactions";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { AutomationPermissions } from "./AutomationPermissions";
import {
  type Client,
  type Command,
  type Permission,
  policyDraft,
  policyPayload,
  type Rule,
  summarizeDraft,
} from "./automation-permissions";
import { applyPermissionPreset, type PermissionPreset } from "./automation-presets";
import { McpPermissionPresets } from "./McpPermissionPresets";
import "./mcp-client-drawer.css";

type McpClientDrawerProps = {
  open: boolean;
  client: Client | null;
  commands: Command[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    permissions: Permission[];
    rules: Rule[];
  }) => Promise<void>;
};

/** 新建或编辑 MCP 客户端的权限配置抽屉 */
export function McpClientDrawer({
  open,
  client,
  commands,
  busy,
  error,
  onClose,
  onSave,
}: McpClientDrawerProps) {
  const { t } = useI18n();
  const [name, setName] = useState(() => client?.name ?? "");
  const [draft, setDraft] = useState(() => policyDraft(client ?? undefined));
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [preset, setPreset] = useState<PermissionPreset>("custom");
  const [showPermissions, setShowPermissions] = useState(true);

  useEffect(() => {
    if (!open) return;
    setName(client?.name ?? "");
    setDraft(policyDraft(client ?? undefined));
    setDirty(false);
    setConfirmDiscard(false);
    setPreset("custom");
    setShowPermissions(true);
  }, [open, client]);

  useWorkspaceUnloadGuard(open && (dirty || busy));

  const policy = policyPayload(draft);
  const stats = summarizeDraft(draft, commands);
  const trimmedName = name.trim();
  const nameTooLong = new TextEncoder().encode(trimmedName).length > limits.maxClientNameBytes;
  const saveDisabled =
    busy || !trimmedName || nameTooLong || !policy.valid || (Boolean(client) && !dirty);

  const handleRequestClose = () => {
    if (busy) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  const handleSubmit = async () => {
    if (saveDisabled) return;
    await onSave({
      ...(client ? { id: client.id } : {}),
      name: trimmedName,
      permissions: policy.permissions,
      rules: policy.rules,
    });
  };

  return (
    <>
      <InspectorDrawer
        footer={
          <div className="ops-mcp-drawer-footer">
            <p>
              <span aria-hidden="true" />
              {t("automation.footerHint", { granted: stats.granted, total: stats.total })}
            </p>
            <div className="ops-mcp-drawer-footer__actions">
              <IqujiButton disabled={busy} onClick={handleRequestClose} variant="secondary">
                {t("common.cancel")}
              </IqujiButton>
              <IqujiButton
                disabled={saveDisabled}
                loading={busy}
                onClick={() => void handleSubmit()}
                variant="primary"
              >
                {client ? t("automation.savePermissions") : t("automation.grant")}
              </IqujiButton>
            </div>
          </div>
        }
        headerMeta={client ? <RecordSnippet label="ID" value={client.id} /> : undefined}
        bodyClassName="ops-mcp-drawer-body"
        className="ops-mcp-drawer"
        onClose={handleRequestClose}
        open={open}
        size="xl"
        title={client ? t("automation.editClient") : t("automation.newClient")}
      >
        <div className="ops-form-stack ops-mcp-drawer-content">
          {error ? <IqujiDiagnosticBanner title={error} tone="danger" /> : null}
          {!policy.valid ? (
            <IqujiDiagnosticBanner compact title={t("automation.invalidScope")} tone="warning" />
          ) : null}

          <section className="ops-mcp-name-section">
            <IqujiField id="ops-mcp-client-name" label={t("automation.client")} required>
              <IqujiInput
                autoFocus={!client}
                disabled={busy}
                id="ops-mcp-client-name"
                onChange={(e) => {
                  setName(e.currentTarget.value);
                  setDirty(true);
                }}
                placeholder={t("automation.clientPlaceholder")}
                value={name}
              />
            </IqujiField>
          </section>

          <McpPermissionPresets
            disabled={busy}
            onChange={(next) => {
              setPreset(next);
              if (next === "custom") {
                setShowPermissions(true);
                return;
              }
              setDraft(applyPermissionPreset(draft, commands, next));
              setDirty(true);
            }}
            value={preset}
          />

          <section className={`ops-mcp-permission-details${showPermissions ? " is-open" : ""}`}>
            <header className="ops-mcp-drawer-tools-head">
              <div className="ops-mcp-tools-heading">
                <span className="ops-mcp-section-heading">
                  <span>03</span>
                  {t("automation.toolsSectionTitle")}
                </span>
                <span className="ops-mcp-grant-summary">
                  <span aria-hidden="true" className="ops-mcp-grant-summary__pulse" />
                  <span>
                    {t("automation.grantedRatio", { granted: stats.granted, total: stats.total })}
                  </span>
                  <span
                    aria-label={t("automation.grantedRatio", {
                      granted: stats.granted,
                      total: stats.total,
                    })}
                    aria-valuemax={stats.total || 1}
                    aria-valuemin={0}
                    aria-valuenow={stats.granted}
                    className="ops-mcp-progress-track"
                    role="progressbar"
                  >
                    <span
                      className="ops-mcp-progress-fill"
                      style={{
                        width: `${stats.total ? (stats.granted / stats.total) * 100 : 0}%`,
                      }}
                    />
                  </span>
                </span>
              </div>
              <IqujiButton
                compact
                iconEnd={<IqujiIcon decorative name="chevron-down" size={14} />}
                onClick={() => setShowPermissions((shown) => !shown)}
                variant="ghost"
              >
                {t(showPermissions ? "automation.collapseTools" : "automation.expandTools")}
              </IqujiButton>
            </header>
            {showPermissions ? (
              <AutomationPermissions
                commands={commands}
                disabled={busy}
                draft={draft}
                key={client?.id ?? "new"}
                setDraft={(next) => {
                  setDraft(next);
                  setDirty(true);
                  setPreset("custom");
                }}
              />
            ) : null}
          </section>
        </div>
      </InspectorDrawer>

      <IqujiConfirmDialog
        cancelLabel={t("common.continueEditing")}
        closeLabel={t("common.close")}
        confirmLabel={t("common.discardChanges")}
        description={t("common.discardConfirmDesc")}
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
        onOpenChange={setConfirmDiscard}
        open={confirmDiscard}
        title={t("common.discardConfirmTitle")}
      />
    </>
  );
}
