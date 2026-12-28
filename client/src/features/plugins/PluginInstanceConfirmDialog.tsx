import { IqujiButton, IqujiSwitch } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import type { PluginInstance, PluginOperation, PluginPackage } from "@/contracts/plugins";
import type { Server } from "@/contracts/types";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import { useI18n } from "@/shared/i18n";
import { FormDialog } from "@/shared/ui/form-dialog";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { CertificateAccountSelect } from "./CertificateAccountSelect";
import { GatewayDriverConfig } from "./GatewayDriverConfig";
import { PluginAdvancedConfig } from "./PluginAdvancedConfig";
import { isMonitoringEnable } from "./plugin-instance-presentation";
import { permissionLabel, pluginOperationPermissions } from "./plugin-operation-permissions";

export type PendingPluginOperation = {
  input: PluginOperation;
  serverId: string;
  instance?: PluginInstance;
  intent?: "enable-build";
};

/** 插件实例安装、配置、升级与启停操作的确认对话框。 */
export function PluginInstanceConfirmDialog({
  pending,
  pkg,
  serverList,
  editable,
  retryInstall,
  config,
  bindings,
  permissions,
  isPending,
  failure,
  onConfig,
  onBindings,
  onPermissions,
  onClose,
  onConfirm,
}: {
  pending: PendingPluginOperation | null;
  pkg?: PluginPackage;
  serverList: Server[];
  editable: boolean;
  retryInstall: boolean;
  config: string;
  bindings: string;
  permissions: string[];
  isPending: boolean;
  failure: unknown;
  onConfig: (value: string) => void;
  onBindings: (value: string) => void;
  onPermissions: (updater: (current: string[]) => string[]) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const accountRequired =
    pkg?.manifest.id === "iquops-cert" && editable && !JSON.parse(config).certificateAccountId;
  const enablingBuild = pending?.intent === "enable-build";
  const enablingMonitoring = isMonitoringEnable(
    pending?.instance?.pluginId ?? pkg?.manifest.id,
    pending?.input.action,
  );
  const previousPermissions = pending?.instance?.permissions ?? [];

  const effectivePermissions = pending
    ? pluginOperationPermissions(pending, permissions, pkg)
    : permissions;
  const selectablePermissions = (pkg?.manifest.permissions ?? []).filter(
    (permission) => !enablingBuild || !previousPermissions.includes(permission),
  );
  const installTitle =
    pkg?.manifest.id === "iquops-tinyslb"
      ? "gatewayWorkspace.installInstance"
      : pkg?.manifest.id === "iquops-frps"
        ? "tunnels.installInstance"
        : pkg?.manifest.id === "iquops-cert"
          ? "certificateWorkspace.installInstance"
          : "plugins.install_plugin";
  const enableLabel = enablingMonitoring
    ? t("pluginPurpose.enableMonitoring")
    : enablingBuild
      ? t("pluginPurpose.enableBuild")
      : undefined;
  const title =
    enableLabel ??
    (retryInstall
      ? t("plugins.retryInstall")
      : pending
        ? t(
            pending.input.action === "install_plugin"
              ? installTitle
              : `plugins.${pending.input.action}`,
          )
        : t("plugins.operation"));
  const description = `${pkg ? pluginDisplayName(pkg.manifest, t) : ""} · ${serverList.find((item) => item.id === pending?.serverId)?.name ?? pending?.serverId ?? ""}`;
  const onOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !isPending) onClose();
  };
  const content = (
    <>
      {enablingMonitoring ? (
        <p>{t("pluginPurpose.monitoringSetup")}</p>
      ) : retryInstall ? (
        <p className="ops-muted">{t("plugins.retryInstallHint")}</p>
      ) : null}
      {enablingBuild ? <p>{t("plugins.enableBuildEffect")}</p> : null}
      {editable && (!enablingMonitoring || !pkg?.builtin || selectablePermissions.length > 0) ? (
        <fieldset
          className="ops-plugin-instance-config ops-form-stack"
          disabled={isPending || retryInstall}
        >
          {pkg?.manifest.id === "iquops-cert" ? (
            <CertificateAccountSelect
              config={config}
              onSelect={(config, bindings) => {
                onConfig(config);
                onBindings(bindings);
              }}
              disabled={pending?.input.action === "upgrade_plugin"}
            />
          ) : pkg?.manifest.id === "iquops-deploy" ? (
            enablingBuild ? null : (
              <p className="ops-muted">{t("pluginRuntime.builtinConfig")}</p>
            )
          ) : pkg?.manifest.id === "iquops-tinyslb" ? (
            <GatewayDriverConfig config={config} onConfig={onConfig} />
          ) : !pkg?.builtin ? (
            <PluginAdvancedConfig
              config={config}
              bindings={bindings}
              onConfig={onConfig}
              onBindings={onBindings}
            />
          ) : enablingMonitoring ? null : (
            <p className="ops-muted">{t("pluginRuntime.builtinConfig")}</p>
          )}
          {selectablePermissions.length ? (
            <fieldset className="ops-plugin-permissions">
              <legend>
                {t(enablingBuild ? "plugins.additionalPermissions" : "plugins.permissions")}
              </legend>
              {!pkg?.builtin ? (
                <p className="ops-muted">{t("plugins.externalPermissionReview")}</p>
              ) : null}
              {selectablePermissions.map((permission) => (
                <div key={permission}>
                  <IqujiSwitch
                    className="ops-plugin-permission-switch"
                    label={permissionLabel(permission, t)}
                    checked={effectivePermissions.includes(permission)}
                    disabled={
                      pending?.input.action === "upgrade_plugin" &&
                      !previousPermissions.includes(permission)
                    }
                    onChange={(event) => {
                      if (
                        pending?.input.action === "upgrade_plugin" &&
                        !previousPermissions.includes(permission)
                      )
                        return;
                      onPermissions((current) =>
                        event.target.checked
                          ? [...new Set([...current, permission])]
                          : current.filter((item) => item !== permission),
                      );
                    }}
                  />
                </div>
              ))}
            </fieldset>
          ) : null}
          {pending?.input.action === "upgrade_plugin" ? (
            <p className="ops-muted">{t("plugins.permissionUpgrade")}</p>
          ) : null}
        </fieldset>
      ) : enablingMonitoring ? null : (
        <p>{t("pluginRuntime.confirmEffect")}</p>
      )}
      {failure ? (
        <RequestErrorNotice title={t("pluginRuntime.operationFailed")} message={String(failure)} />
      ) : null}
    </>
  );
  if (pending?.input.action === "stop_plugin" || pending?.input.action === "uninstall_plugin")
    return (
      <IqujiConfirmDialog
        open
        title={title}
        description={description}
        layout="compact"
        width="min(92vw, 540px)"
        confirmLabel={t("common.confirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={isPending}
        mandatory={isPending}
        onOpenChange={onOpenChange}
        onConfirm={onConfirm}
      >
        {content}
      </IqujiConfirmDialog>
    );
  return (
    <FormDialog
      open={pending !== null}
      title={title}
      description={description}
      layout="compact"
      width="min(92vw, 620px)"
      closeLabel={t("common.close")}
      mandatory={isPending}
      onOpenChange={onOpenChange}
      actions={
        <div className="ops-dialog-actions">
          <IqujiButton
            style={{ width: "auto", flex: "0 0 auto" }}
            variant="secondary"
            disabled={isPending}
            onClick={onClose}
          >
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            variant="primary"
            style={{ width: "auto", flex: "0 0 auto" }}
            loading={isPending}
            disabled={isPending || accountRequired}
            onClick={onConfirm}
          >
            {enableLabel ??
              t(
                pending?.input.action === "configure_plugin"
                  ? "common.save"
                  : "pluginPurposeDetail.continue",
              )}
          </IqujiButton>
        </div>
      }
    >
      {content}
    </FormDialog>
  );
}
