import { IqujiAlert, IqujiCheckbox } from "@iquji-community/web-component";
import { useState } from "react";
import type { PluginInstance, PluginPackage } from "@/contracts/plugins";
import { CertificateAccountSelect } from "@/features/plugins/CertificateAccountSelect";
import { DeploymentPluginConfig } from "@/features/plugins/DeploymentPluginConfig";
import { PluginAdvancedConfig } from "@/features/plugins/PluginAdvancedConfig";
import { permissionLabel } from "@/features/plugins/plugin-operation-permissions";
import { useI18n } from "@/shared/i18n";
import { JsonInspector } from "@/shared/ui/json-inspector";
import type { TemplatePluginBinding } from "./template-plugin-dependencies";

export function ExistingTemplatePlugin({ instance }: { instance: PluginInstance }) {
  const { t } = useI18n();
  return (
    <div className="ops-stack">
      <p className="ops-muted">{t("templateInstall.reuseInstanceHint")}</p>
      <div className="ops-stack">
        <strong>{t("plugins.permissions")}</strong>
        {instance.permissions.length ? (
          <p className="ops-muted">
            {instance.permissions.map((permission) => permissionLabel(permission, t)).join(" · ")}
          </p>
        ) : (
          <span className="ops-muted">{t("templateInstall.noGrantedPermissions")}</span>
        )}
      </div>
      <details className="ops-template-binding-details">
        <summary>{t("templateInstall.viewInstalledConfiguration")}</summary>
        <div className="ops-stack">
          <JsonInspector
            value={instance.config}
            label={t("plugins.config")}
            documentKey={`${instance.id}:config`}
          />
          <JsonInspector
            value={instance.hostBindings ?? []}
            label={t("plugins.hostBindings")}
            documentKey={`${instance.id}:bindings`}
          />
        </div>
      </details>
    </div>
  );
}

export function TemplatePluginBindingEditor({
  pkg,
  initial,
  requiresBuild,
  onChange,
  onValidity,
}: {
  pkg: PluginPackage;
  initial: TemplatePluginBinding;
  requiresBuild: boolean;
  onChange: (binding: TemplatePluginBinding) => void;
  onValidity: (valid: boolean) => void;
}) {
  const { t } = useI18n();
  const [config, setConfig] = useState(() => JSON.stringify(initial.config ?? {}, null, 2));
  const [bindings, setBindings] = useState(() =>
    JSON.stringify(initial.hostBindings ?? [], null, 2),
  );
  const [permissions, setPermissions] = useState((initial.permissions ?? []) as string[]);
  const [invalid, setInvalid] = useState(false);

  const update = (nextConfig: string, nextBindings: string, nextPermissions: string[]) => {
    setConfig(nextConfig);
    setBindings(nextBindings);
    setPermissions(nextPermissions);
    try {
      const parsedConfig: unknown = JSON.parse(nextConfig);
      const parsedBindings: unknown = JSON.parse(nextBindings);
      if (
        !parsedConfig ||
        typeof parsedConfig !== "object" ||
        Array.isArray(parsedConfig) ||
        !Array.isArray(parsedBindings)
      )
        throw new Error("INVALID_JSON_SHAPE");
      if (requiresBuild && (parsedConfig as Record<string, unknown>).role !== "build")
        throw new Error("DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED");
      setInvalid(false);
      onValidity(true);
      onChange({
        ...initial,
        config: parsedConfig,
        hostBindings: parsedBindings,
        permissions: [...new Set([...nextPermissions])],
      });
    } catch {
      setInvalid(true);
      onValidity(false);
    }
  };
  return (
    <div className="ops-stack">
      {pkg.builtin && pkg.manifest.capabilities.includes("certificate-http01") ? (
        <CertificateAccountSelect
          config={config}
          onSelect={(nextConfig, nextBindings) => update(nextConfig, nextBindings, permissions)}
        />
      ) : pkg.builtin && pkg.manifest.capabilities.includes("application-deployment") ? (
        requiresBuild ? (
          <div className="ops-stack">
            <strong>{t("deployments.roleBuild")}</strong>
            <p className="ops-muted">{t("templateInstall.requiredBuildRole")}</p>
          </div>
        ) : (
          <DeploymentPluginConfig
            config={config}
            onConfig={(raw) => update(raw, bindings, permissions)}
          />
        )
      ) : !pkg.builtin ? (
        <PluginAdvancedConfig
          config={config}
          bindings={bindings}
          onConfig={(raw) => update(raw, bindings, permissions)}
          onBindings={(raw) => update(config, raw, permissions)}
        />
      ) : null}
      {invalid && <IqujiAlert tone="danger" title={t("operations.editorInvalid")} />}
      {!pkg.builtin && pkg.manifest.permissions.length ? (
        <p className="ops-muted">{t("plugins.externalPermissionReview")}</p>
      ) : null}
      {permissions.map((permission) => (
        <IqujiCheckbox
          key={permission}
          checked={permissions.includes(permission)}
          label={permissionLabel(permission, t)}
          disabled
        />
      ))}
    </div>
  );
}
