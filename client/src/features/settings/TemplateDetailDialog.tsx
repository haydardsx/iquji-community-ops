import { IqujiButton, IqujiTag } from "@iquji-community/web-component";
import { IqujiTextEditor } from "@iquji-community/web-editor/text";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMemo } from "react";
import type { ApplicationTemplate } from "@/features/projects/api";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import "./ApplicationTemplatesSection.css";

export type TemplateSummary = {
  sourceLabel: string | null;
  image: string | null;
  portsCount: number;
  volumesCount: number;
  envCount: number;
  ports: string[];
  volumes: string[];
};

/** 提取模板 JSON 配置中的来源、端口、持久卷与环境变量摘要。 */
export function extractTemplateSummary(config?: Record<string, unknown>): TemplateSummary {
  if (!config) {
    return {
      sourceLabel: null,
      image: null,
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

  const sourceLabel =
    image ??
    (provider === "git" && repoUrl
      ? `git · ${repoUrl}`
      : pkgName
        ? `${provider} · ${pkgName}${pkgVer ? `@${pkgVer}` : ""}`
        : provider || null);

  const swarm = (config.swarmRuntime as Record<string, unknown>) ?? {};
  const rawPorts = Array.isArray(swarm.ports) ? swarm.ports : [];
  const rawVolumes = Array.isArray(swarm.volumes) ? swarm.volumes : [];
  const ports = rawPorts.map((item) => {
    const port = item as Record<string, unknown>;
    const proto = typeof port.protocol === "string" ? port.protocol.toUpperCase() : "TCP";
    const name = typeof port.name === "string" && port.name ? port.name : proto;
    const target = port.targetPort ?? port.containerPort ?? "";
    return `${name} (${proto} ${target})`;
  });
  const volumes = rawVolumes.map((item) => {
    const vol = item as Record<string, unknown>;
    return `${String(vol.name ?? "")} → ${String(vol.target ?? "")}`;
  });
  const envCount = Array.isArray(config.environmentVariables)
    ? config.environmentVariables.length
    : 0;

  return {
    sourceLabel,
    image,
    portsCount: rawPorts.length,
    volumesCount: rawVolumes.length,
    envCount,
    ports,
    volumes,
  };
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
                  <code className="ops-overview-code">{template.id}</code>
                </div>
              </div>
              <div className="ops-template-summary__row">
                <div className="ops-template-summary__label">
                  <span className="ops-template-summary__label-text">
                    {t("templates.sourceSummary")}
                  </span>
                </div>
                <div className="ops-template-summary__value">
                  {summary.sourceLabel ? (
                    <code className="ops-overview-code">{summary.sourceLabel}</code>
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
                      {summary.volumes.map((item) => (
                        <code key={item} className="ops-overview-code">
                          {item}
                        </code>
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
                    <IqujiTag key={dep.pluginId} size="sm" tone="info">
                      {dep.pluginId} · v{dep.version} ({t(`templateInstall.${dep.role}`)})
                    </IqujiTag>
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
