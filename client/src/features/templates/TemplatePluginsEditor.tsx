import {
  IqujiCheckbox,
  IqujiLoadingState,
  IqujiSelect,
  IqujiTag,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import type { PluginPackage } from "@/contracts/plugins";
import { fetchPluginPackages, pluginQueryKey } from "@/features/plugins/api";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import { permissionLabel } from "@/features/plugins/plugin-operation-permissions";
import type { ApplicationTemplate } from "@/features/projects/api";
import { useI18n } from "@/shared/i18n";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import "./TemplatePluginsEditor.css";

type Dependency = NonNullable<ApplicationTemplate["plugins"]>[number];
type EditorProps = { value: Dependency[]; onChange: (value: Dependency[]) => void };

/** 每个已选插件在自身条目内分配角色，权限和动作继续分别确认。 */
function TemplatePluginRole({
  dependency,
  displayName,
  pkg,
  value,
  onChange,
}: EditorProps & { dependency: Dependency; displayName: string; pkg?: PluginPackage }) {
  const { t } = useI18n();
  const update = (patch: Partial<Dependency>) =>
    onChange(value.map((item) => (item === dependency ? { ...item, ...patch } : item)));
  return (
    <div className="ops-template-plugin-role-row">
      {pkg?.manifest.workspace?.description && (
        <p className="ops-template-plugin-role-row__description">
          {pkg.manifest.workspace.description}
        </p>
      )}
      <div className="ops-template-plugin-role-row__control">
        <span className="ops-template-plugin-role-row__label">{t("templateInstall.role")}</span>
        <div className="ops-template-plugin-role-row__select">
          <IqujiSelect
            aria-label={`${displayName} ${t("templateInstall.role")}`}
            compact
            value={dependency.role}
            options={(["runtime", "gateway", "build"] as const).map((role) => ({
              value: role,
              label: t(`templateInstall.${role}`),
            }))}
            onValueChange={(role) => {
              if (!role) return;
              update({
                role: role as Dependency["role"],
                action: undefined,
                config:
                  role === "build" && pkg?.manifest.capabilities.includes("jenkins-build")
                    ? { ...dependency.config, role: "build" }
                    : dependency.config?.role === "build"
                      ? {}
                      : dependency.config,
              });
            }}
          />
        </div>
      </div>
      {pkg?.manifest.permissions.map((permission) => (
        <IqujiCheckbox
          key={permission}
          label={permissionLabel(permission, t)}
          checked={Boolean(dependency.permissions?.includes(permission))}
          onChange={(event) =>
            update({
              permissions: event.currentTarget.checked
                ? [...(dependency.permissions ?? []), permission]
                : dependency.permissions?.filter((entry) => entry !== permission),
            })
          }
        />
      ))}
      {pkg?.manifest.templateAction && dependency.role === "runtime" && (
        <IqujiCheckbox
          label={pkg.manifest.templateAction}
          checked={dependency.action === pkg.manifest.templateAction}
          onChange={(event) =>
            update({
              action: event.currentTarget.checked ? pkg.manifest.templateAction : undefined,
            })
          }
        />
      )}
      {dependency.role === "runtime" && pkg?.manifest.capabilities.includes("jenkins-build") && (
        <IqujiCheckbox
          label={t("deployments.roleBuild")}
          checked={value.some(
            (item) => item.pluginId === dependency.pluginId && item.role === "build",
          )}
          onChange={(event) =>
            onChange(
              event.currentTarget.checked
                ? [
                    ...value,
                    {
                      pluginId: dependency.pluginId,
                      version: dependency.version,
                      role: "build",
                      config: { role: "build" },
                      permissions: [],
                    },
                  ]
                : value.filter(
                    (item) => item.pluginId !== dependency.pluginId || item.role !== "build",
                  ),
            )
          }
        />
      )}
    </div>
  );
}

/** 插件组合采用单列条目，角色设置置于对应插件下方，避免窄列中的文字挤压。 */
export function TemplatePluginsEditor({ value, onChange }: EditorProps) {
  const { t } = useI18n();
  const catalog = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const packages = catalog.data?.items ?? [];
  const entries: { id: string; pluginId: string; version: string; pkg?: PluginPackage }[] =
    packages.map((pkg) => ({
      id: pkg.id,
      pluginId: pkg.manifest.id,
      version: pkg.manifest.version,
      pkg,
    }));
  // 保留目录暂不可用的已选版本，避免编辑时隐藏其角色或丢失用户选择。
  for (const dependency of value) {
    if (
      !entries.some(
        (entry) => entry.pluginId === dependency.pluginId && entry.version === dependency.version,
      )
    ) {
      entries.push({ id: `${dependency.pluginId}@${dependency.version}`, ...dependency });
    }
  }
  return (
    <section className="ops-template-plugins-section">
      <div className="ops-template-plugins-head">
        <h3 className="ops-template-editor__heading">{t("templateInstall.dependencies")}</h3>
        {value.length > 0 ? (
          <IqujiTag size="sm" tone="info">
            {value.length}
          </IqujiTag>
        ) : null}
      </div>
      <p className="ops-template-plugins-description">{t("templateInstall.dependenciesHint")}</p>
      {catalog.isPending && entries.length === 0 ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : (
        <div className="ops-template-plugins-grid">
          {entries.map(({ id, pluginId, version, pkg }) => {
            const selected = value.filter(
              (item) => item.pluginId === pluginId && item.version === version,
            );
            const checked = selected.length > 0;
            const displayName = pkg ? pluginDisplayName(pkg.manifest, t) : pluginId;
            return (
              <div
                className="ops-template-plugin-tile"
                data-selected={checked ? "true" : undefined}
                key={id}
              >
                <div className="ops-template-plugin-tile__header">
                  <IqujiCheckbox
                    className="ops-template-plugin-tile__choice"
                    label={displayName}
                    checked={checked}
                    onChange={(event) =>
                      onChange(
                        event.currentTarget.checked
                          ? [
                              ...value.filter((item) => item.pluginId !== pluginId),
                              {
                                pluginId,
                                version,
                                role: pkg?.manifest.capabilities.includes("application-deployment")
                                  ? "runtime"
                                  : "gateway",
                              },
                            ]
                          : value.filter((item) => item.pluginId !== pluginId),
                      )
                    }
                  />
                  <span className="ops-template-plugin-tile__version">{version}</span>
                </div>
                {checked && (
                  <div className="ops-template-plugin-roles">
                    {!pkg && (
                      <RecordSnippet inline value={pluginId} label={t("pluginCatalog.identity")} />
                    )}
                    {selected.map((dependency) => (
                      <TemplatePluginRole
                        key={`${dependency.pluginId}:${dependency.role}`}
                        dependency={dependency}
                        displayName={displayName}
                        pkg={pkg}
                        value={value}
                        onChange={onChange}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
