import {
  IqujiCheckbox,
  IqujiLoadingState,
  IqujiSelect,
  IqujiTag,
} from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { fetchPluginPackages, pluginQueryKey } from "@/features/plugins/api";
import { pluginDisplayName } from "@/features/plugins/plugin-display-name";
import type { ApplicationTemplate } from "@/features/projects/api";
import { useI18n } from "@/shared/i18n";
import "./TemplatePluginsEditor.css";

type Dependency = NonNullable<ApplicationTemplate["plugins"]>[number];

/** 模板依赖插件紧凑选择器：多列平铺勾选插件，仅对已选插件展示精简的角色分配行。 */
export function TemplatePluginsEditor({
  value,
  onChange,
}: {
  value: Dependency[];
  onChange: (value: Dependency[]) => void;
}) {
  const { t } = useI18n();
  const catalog = useQuery({
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
  });
  const packages = catalog.data?.items ?? [];

  const selectedEntries = value.map((item) => {
    const pkg = packages.find((entry) => entry.manifest.id === item.pluginId);
    return {
      dependency: item,
      displayName: pkg ? pluginDisplayName(pkg.manifest, t) : item.pluginId,
    };
  });

  return (
    <section className="ops-form-section">
      <div className="ops-form-section__header">
        <div className="ops-template-plugins-head">
          <h5 className="ops-form-section__title">{t("templateInstall.dependencies")}</h5>
          {value.length > 0 ? (
            <IqujiTag size="sm" tone="info">
              {value.length}
            </IqujiTag>
          ) : null}
        </div>
        <p className="ops-form-section__description">{t("templateInstall.dependenciesHint")}</p>
      </div>
      {catalog.isPending && packages.length === 0 ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : (
        <div className="ops-template-plugins-grid">
          {packages.map((pkg) => {
            const selected = value.find((item) => item.pluginId === pkg.manifest.id);
            const checked = Boolean(selected && selected.version === pkg.manifest.version);
            return (
              <div
                className="ops-template-plugin-tile"
                data-selected={checked ? "true" : undefined}
                key={pkg.id}
              >
                <IqujiCheckbox
                  className="ops-template-plugin-tile__choice"
                  label={pluginDisplayName(pkg.manifest, t)}
                  checked={checked}
                  onChange={(event) =>
                    onChange(
                      event.currentTarget.checked
                        ? [
                            ...value.filter((item) => item.pluginId !== pkg.manifest.id),
                            {
                              pluginId: pkg.manifest.id,
                              version: pkg.manifest.version,
                              role: pkg.manifest.id === "iquops-deploy" ? "runtime" : "gateway",
                            },
                          ]
                        : value.filter((item) => item.pluginId !== pkg.manifest.id),
                    )
                  }
                />
                <span className="ops-template-plugin-tile__version">{pkg.manifest.version}</span>
              </div>
            );
          })}
        </div>
      )}
      {selectedEntries.length > 0 ? (
        <div className="ops-template-plugin-roles">
          {selectedEntries.map(({ dependency, displayName }) => (
            <div className="ops-template-plugin-role-row" key={dependency.pluginId}>
              <div className="ops-template-plugin-role-row__name">
                <strong>{displayName}</strong>
                <span className="ops-template-plugin-tile__version">{dependency.version}</span>
              </div>
              <div className="ops-template-plugin-role-row__control">
                <span className="ops-template-plugin-role-row__label">
                  {t("templateInstall.role")}
                </span>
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
                      onChange(
                        value.map((item) =>
                          item.pluginId === dependency.pluginId
                            ? { ...item, role: role as Dependency["role"] }
                            : item,
                        ),
                      );
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
