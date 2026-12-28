import { IqujiButton, IqujiTag } from "@iquji-community/web-component";
import { IqujiTextEditor } from "@iquji-community/web-editor/text";
import { useMemo } from "react";
import type { ApplicationTemplate } from "@/features/projects/api";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import "./ApplicationTemplatesSection.css";

export type TemplateSummary = {
  source: { prefix?: string; value: string } | null;
  portsCount: number;
  volumesCount: number;
  envCount: number;
  ports: string[];
  volumes: { name: string; target: string }[];
};

/** 提取模板 JSON 配置中的来源、端口、持久卷与环境变量摘要。 */
export function extractTemplateSummary(config?: Record<string, unknown>): TemplateSummary {
  if (!config) {
    return {
      source: null,
      portsCount: 0,
      volumesCount: 0,
      envCount: 0,
      ports: [],
      volumes: [],
    };
  }
  const source = (config.sourceConfig as Record<string, unknown>) ?? {};
  const provider = typeof source.provider === "string" ? source.provider : "";
  const image =
    typeof source.image === "string" && source.image.trim() ? source.image.trim() : null;
  const repoUrl =
    typeof source.repositoryUrl === "string" && source.repositoryUrl.trim()
      ? source.repositoryUrl.trim()
      : null;
  const pkgName =
    typeof source.packageName === "string" && source.packageName.trim()
      ? source.packageName.trim()
      : null;
  const pkgVer = typeof source.version === "string" ? source.version.trim() : "";

  const sourceSummary = image
    ? { value: image }
    : provider === "git" && repoUrl
      ? { prefix: provider, value: repoUrl }
      : pkgName
        ? { prefix: provider, value: `${pkgName}${pkgVer ? `@${pkgVer}` : ""}` }
        : provider
          ? { value: provider }
          : null;

  const container = (config.containerConfig as Record<string, unknown>) ?? {};
  const rawPorts = Array.isArray(container.ports) ? container.ports : [];
  const rawVolumes = Array.isArray(container.volumes) ? container.volumes : [];
  const ports = rawPorts.map((item) => {
    const port = item as Record<string, unknown>;
    const proto = typeof port.protocol === "string" ? port.protocol.toUpperCase() : "TCP";
    const name = typeof port.name === "string" && port.name ? port.name : proto;
    const target = port.targetPort ?? "";
    return `${name} (${proto} ${target})`;
  });
  const volumes = rawVolumes.map((item) => {
    const vol = item as Record<string, unknown>;
    return { name: String(vol.name ?? ""), target: String(vol.target ?? "") };
  });
  const envCount = Array.isArray(config.environmentVariables)
    ? config.environmentVariables.length
    : 0;

  return {
    source: sourceSummary,
    portsCount: rawPorts.length,
    volumesCount: rawVolumes.length,
    envCount,
    ports,
    volumes,
  };
}

/** 来源类型仅供辨认，复制时保留可直接使用的地址或包名。 */
export function TemplateSourceSummary({
  source,
}: {
  source: NonNullable<TemplateSummary["source"]>;
}) {
  const { t } = useI18n();
  return (
    <span className="ops-template-reference">
      {source.prefix ? <span className="ops-muted">{source.prefix} ·</span> : null}
      <RecordSnippet inline value={source.value} label={t("templates.sourceSummary")} />
    </span>
  );
}

/** 应用模板只读详情弹窗：直观查看来源、端口、持久卷、依赖插件与完整配置 JSON。 */
export function TemplateDetailDialog({
  template,
  onClose,
  onEdit,
  onDelete,
  onInstall,
}: {
  template: ApplicationTemplate | null;
  onClose: () => void;
  onEdit: (item: ApplicationTemplate) => void;
  onDelete: (item: ApplicationTemplate) => void;
  onInstall: (item: ApplicationTemplate) => void;
}) {
  const { t } = useI18n();
  const summary = useMemo(() => extractTemplateSummary(template?.config), [template?.config]);
  const formattedJson = useMemo(
    () => (template ? JSON.stringify(template.config ?? {}, null, 2) : "{}"),
    [template],
  );

  return (
    <ExpandableFormDialog
      expandable
      open={Boolean(template)}
      width="640px"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        template ? `${t("templates.detailsTitle")} · ${template.name}` : t("templates.detailsTitle")
      }
      description={template ? template.description || t("templates.noDescription") : undefined}
      actions={
        template ? (
          <>
            <IqujiButton
              variant="danger"
              iconStart={<IqujiIcon decorative name="trash" size={14} />}
              onClick={() => {
                onClose();
                onDelete(template);
              }}
            >
              {t("common.delete")}
            </IqujiButton>
            <IqujiButton
              variant="secondary"
              iconStart={<IqujiIcon decorative name="pencil" size={14} />}
              onClick={() => {
                onClose();
                onEdit(template);
              }}
            >
              {t("common.edit")}
            </IqujiButton>
            <IqujiButton
              onClick={() => {
                onClose();
                onInstall(template);
              }}
            >
              {t("templateInstall.install")}
            </IqujiButton>
          </>
        ) : null
      }
    >
      {template ? (
        <div className="ops-dialog-editor-layout">
          <div className="ops-form-stack">
            <div className="ops-template-summary">
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">{t("templates.id")}</span>
                </div>
                <div className="ops-template-summary__value">
                  <RecordSnippet inline value={template.id} label={t("templates.id")} />
                </div>
              </div>
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">
                    {t("templates.sourceSummary")}
                  </span>
                </div>
                <div className="ops-template-summary__value">
                  {summary.source ? (
                    <TemplateSourceSummary source={summary.source} />
                  ) : (
                    <span className="ops-muted">{t("common.notConfigured")}</span>
                  )}
                </div>
              </div>
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">
                    {t("templates.portsSummary")}
                  </span>
                </div>
                <div className="ops-template-summary__value">
                  {summary.ports.length ? (
                    <span className="ops-overview-inline-meta">
                      {summary.ports.map((item) => (
                        <IqujiTag key={item} size="sm" tone="neutral">
                          {item}
                        </IqujiTag>
                      ))}
                    </span>
                  ) : (
                    <span className="ops-muted">{t("common.notConfigured")}</span>
                  )}
                </div>
              </div>
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">
                    {t("templates.volumesSummary")}
                  </span>
                </div>
                <div className="ops-template-summary__value">
                  {summary.volumes.length ? (
                    <span className="ops-overview-inline-meta">
                      {summary.volumes.map(({ name, target }) => (
                        <span className="ops-template-reference" key={`${name}:${target}`}>
                          <RecordSnippet inline value={name} label={t("projects.volumeName")} />
                          {" → "}
                          <RecordSnippet inline value={target} label={t("projects.mountTarget")} />
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="ops-muted">{t("common.notConfigured")}</span>
                  )}
                </div>
              </div>
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">
                    {t("templates.variablesSummary")}
                  </span>
                </div>
                <div className="ops-template-summary__value">
                  <IqujiTag size="sm" tone="neutral">
                    {t("templates.variablesCount", { count: summary.envCount })}
                  </IqujiTag>
                </div>
              </div>
            </div>

            {template.plugins?.length ? (
              <section className="ops-form-section">
                <h4 className="ops-form-section__title">{t("templateInstall.dependencies")}</h4>
                <div className="ops-overview-inline-meta">
                  {template.plugins.map((dep) => (
                    <span className="ops-template-reference" key={dep.pluginId}>
                      <RecordSnippet
                        inline
                        value={dep.pluginId}
                        label={t("pluginCatalog.identity")}
                      />
                      <IqujiTag size="sm" tone="info">
                        v{dep.version} ({t(`templateInstall.${dep.role}`)})
                      </IqujiTag>
                    </span>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
          <section className="ops-form-section ops-dialog-editor-main">
            <h4 className="ops-form-section__title">{t("templates.deployConfig")}</h4>
            <div className="ops-template-drawer__editor-wrapper ops-template-drawer__editor-wrapper--compact">
              <IqujiTextEditor
                className="ops-dialog-text-editor"
                ariaLabel={t("templates.config")}
                documentKey={`template-detail-${template.id}`}
                labels={{
                  edit: t("operations.editorEdit"),
                  preview: t("operations.editorPreview"),
                  format: t("operations.editorFormat"),
                  invalid: t("operations.editorInvalid"),
                }}
                onChange={() => {}}
                preset="json"
                readOnly
                value={formattedJson}
              />
            </div>
          </section>
        </div>
      ) : null}
    </ExpandableFormDialog>
  );
}
