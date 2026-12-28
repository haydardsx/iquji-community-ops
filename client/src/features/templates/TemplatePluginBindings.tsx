import { IqujiAlert, IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchPluginInstances, fetchPluginPackages, pluginQueryKey } from "@/features/plugins/api";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import type { ApplicationTemplate } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { ExistingTemplatePlugin, TemplatePluginBindingEditor } from "./TemplatePluginBindingEditor";
import {
  cleanTemplatePluginBindings,
  pluginConfigFingerprint,
  resolveTemplatePlugins,
  type TemplatePluginBinding,
  templatePluginInitialBinding,
  templatePluginReuseConflict,
} from "./template-plugin-dependencies";

export function TemplatePluginBindings({
  template,
  roles,
  servers,
  value,
  onChange,
  onValidity,
}: {
  template: ApplicationTemplate;
  roles: Record<string, string>;
  servers: { id: string; name: string }[];
  value: TemplatePluginBinding[];
  onChange: (value: TemplatePluginBinding[]) => void;
  onValidity: (valid: boolean) => void;
}) {
  const { t } = useI18n();
  const serverLabel = (id: string) =>
    servers.find((server) => server.id === id)?.name || (
      <RecordSnippet inline value={id} label={t("servers.title")} />
    );
  const catalog = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
  });
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const resolution = resolveTemplatePlugins(template, roles, catalog.data?.items ?? []);
  const runtime = resolution.items.filter(
    (item) =>
      item.origin === "direct" &&
      item.serverId === roles.runtime &&
      item.pkg.manifest.capabilities.includes("application-deployment") &&
      template.plugins?.some(
        (p) =>
          p.pluginId === item.pluginId &&
          p.role === "runtime" &&
          (item.pkg.builtin || Boolean(p.action && p.action === item.pkg.manifest.templateAction)),
      ),
  );
  const needsBuild =
    (template.config.sourceConfig as { provider?: string } | undefined)?.provider === "git";
  const missingProvider =
    runtime.length !== 1 ||
    (needsBuild &&
      !resolution.items.some(
        (item) => item.requiresBuild && item.pkg.manifest.capabilities.includes("jenkins-build"),
      ));
  const entries = resolution.items.map((dependency) => {
    const existing = instances.data?.items.find(
      (instance) =>
        instance.pluginId === dependency.pluginId && instance.serverId === dependency.serverId,
    );
    return {
      dependency,
      editorKey: `${template.id}:${dependency.key}:${dependency.version}:${pluginConfigFingerprint([dependency.config, dependency.permissions, dependency.requiresBuild])}`,
      existing,
      conflict: existing ? templatePluginReuseConflict(dependency, existing) : null,
    };
  });
  const loaded = catalog.isSuccess && instances.isSuccess;
  const valid =
    loaded &&
    !missingProvider &&
    !resolution.issues.length &&
    !resolution.missingRoles.length &&
    entries.every(({ editorKey, existing, conflict, dependency }) => {
      if (conflict) return false;
      if (existing) return true;
      if (invalid[editorKey]) return false;
      if (
        dependency.pkg.builtin &&
        dependency.pkg.manifest.capabilities.includes("certificate-http01")
      ) {
        const selected = templatePluginInitialBinding(dependency, value).config as
          | Record<string, unknown>
          | undefined;
        return Boolean(selected?.certificateAccountId);
      }
      return true;
    });
  useEffect(() => onValidity(Boolean(valid)), [valid, onValidity]);
  // 只提交当前依赖图的新实例绑定，避免覆盖已有实例或携带换服务器前的旧绑定。
  useEffect(() => {
    if (!loaded || resolution.issues.length || resolution.missingRoles.length) return;
    const next = cleanTemplatePluginBindings(value, resolution.items, instances.data.items);
    if (pluginConfigFingerprint(next) !== pluginConfigFingerprint(value)) onChange(next);
  }, [
    loaded,
    resolution.items,
    resolution.issues.length,
    resolution.missingRoles.length,
    instances.data,
    value,
    onChange,
  ]);
  return (
    <section className="ops-form-section">
      <h5>{t("templateInstall.dependencies")}</h5>
      {!loaded && !catalog.error && !instances.error ? (
        <p className="ops-muted">{t("common.loading")}</p>
      ) : null}
      {catalog.error || instances.error ? (
        <IqujiAlert tone="danger" title={t("templateInstall.dependenciesUnavailable")}>
          <p>{errorMessage(catalog.error ?? instances.error, t)}</p>
          <IqujiButton
            variant="secondary"
            onClick={() => {
              void catalog.refetch();
              void instances.refetch();
            }}
          >
            {t("common.retry")}
          </IqujiButton>
        </IqujiAlert>
      ) : null}
      {loaded &&
        !resolution.missingRoles.length &&
        !resolution.issues.length &&
        missingProvider && (
          <IqujiAlert
            tone="danger"
            title={t("operations.error.APPLICATION_TEMPLATE_PROVIDER_REQUIRED")}
          />
        )}
      {resolution.missingRoles.length ? (
        <p className="ops-muted">{t("templateInstall.assignRolesFirst")}</p>
      ) : null}
      {loaded &&
        resolution.issues.map((issue) => (
          <IqujiAlert
            key={`${issue.code}:${issue.pluginId}:${issue.serverId}`}
            tone="danger"
            title={t("templateInstall.dependencyConflict")}
          >
            <RecordSnippet inline value={issue.pluginId} label={t("pluginCatalog.identity")} />
            {" · "}
            {serverLabel(issue.serverId)}: {errorMessage(new Error(issue.code), t)}
          </IqujiAlert>
        ))}
      {loaded && (
        <div className="ops-template-bindings">
          {entries.map(({ dependency, editorKey, existing, conflict }) => (
            <article className="ops-template-binding" key={dependency.key}>
              <header className="ops-template-binding-header">
                <div>
                  <strong>{pluginDisplayName(dependency.pkg.manifest, t)}</strong>
                  <p className="ops-muted">
                    {serverLabel(dependency.serverId)} · {dependency.version}
                  </p>
                </div>
                <IqujiBadge tone={existing ? "neutral" : "info"}>
                  {t(
                    existing
                      ? "templateInstall.reuseInstance"
                      : `templateInstall.dependencyOrigin.${dependency.origin}`,
                  )}
                </IqujiBadge>
              </header>
              {conflict ? (
                <RequestErrorNotice
                  title={t("templateInstall.existingInstanceConflict")}
                  message={errorMessage(new Error(conflict), t)}
                />
              ) : null}
              {existing ? (
                <ExistingTemplatePlugin instance={existing} />
              ) : (
                <TemplatePluginBindingEditor
                  key={editorKey}
                  pkg={dependency.pkg}
                  initial={templatePluginInitialBinding(dependency, value)}
                  requiresBuild={dependency.requiresBuild}
                  onValidity={(isValid) => setInvalid((old) => ({ ...old, [editorKey]: !isValid }))}
                  onChange={(next) =>
                    onChange([
                      ...value.filter(
                        (item) =>
                          !(
                            item.pluginId === dependency.pluginId &&
                            item.serverId === dependency.serverId
                          ),
                      ),
                      next,
                    ])
                  }
                />
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
