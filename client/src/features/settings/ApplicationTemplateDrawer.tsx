import { IqujiButton, IqujiField, IqujiInput, IqujiTag } from "@iquji-community/web-component";
import { IqujiTextEditor } from "@iquji-community/web-editor/text";
import { useEffect, useMemo, useState } from "react";
import type { ApplicationTemplate } from "@/features/projects/api";
import { TemplatePluginsEditor } from "@/features/templates/TemplatePluginsEditor";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";
import "./ApplicationTemplatesSection.css";
import "./ApplicationTemplateEditorDialog.css";

export interface TemplateDraft {
  original: string | null;
  id: string;
  name: string;
  description: string;
  config: string;
  plugins: NonNullable<ApplicationTemplate["plugins"]>;
}

export interface ApplicationTemplateDrawerProps {
  open: boolean;
  draft: TemplateDraft | null;
  loading?: boolean;
  onClose: () => void;
  onSave: (item: TemplateDraft) => void;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-_]*$/;

export function resolveTemplateIcon(id: string): IqujiIconName {
  const lower = id.toLowerCase();
  if (lower.includes("git")) return "code";
  if (
    lower.includes("db") ||
    lower.includes("sql") ||
    lower.includes("mongo") ||
    lower.includes("redis")
  ) {
    return "server";
  }
  // 应用模板代表可复用的布局，使用布局图标与插件能力图标区分。
  return "layout-dashboard";
}

/** 模板编辑保留既有弹窗尺寸，左侧顺序编辑资料和依赖，右侧编辑部署配置。 */
export function ApplicationTemplateDrawer({
  open,
  draft,
  loading = false,
  onClose,
  onSave,
}: ApplicationTemplateDrawerProps) {
  const { t } = useI18n();
  const [form, setForm] = useState<TemplateDraft>(
    () =>
      draft ?? {
        original: null,
        id: "",
        name: "",
        description: "",
        config: "{}",
        plugins: [],
      },
  );

  useEffect(() => {
    if (draft) setForm(draft);
  }, [draft]);

  const jsonParseResult = useMemo(() => {
    try {
      const parsed = JSON.parse(form.config);
      return { ok: true, data: parsed, error: null };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [form.config]);

  const idValid = useMemo(() => {
    const trimmed = form.id.trim();
    return Boolean(trimmed) && ID_PATTERN.test(trimmed);
  }, [form.id]);

  const isEditing = Boolean(form.original);
  const canSave =
    !loading && Boolean(form.name.trim()) && (isEditing ? true : idValid) && jsonParseResult.ok;

  const handleFormat = () => {
    if (jsonParseResult.ok && jsonParseResult.data) {
      setForm((prev) => ({
        ...prev,
        config: JSON.stringify(jsonParseResult.data, null, 2),
      }));
    }
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      original: form.original,
      id: form.id.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      config: form.config,
      plugins: form.plugins,
    });
  };

  return (
    <ExpandableFormDialog
      className="ops-template-editor-dialog"
      expandable
      open={open && Boolean(draft)}
      width="740px"
      title={
        isEditing
          ? t("templates.editTemplateTitle", { name: form.name || form.id })
          : t("templates.newTemplateTitle")
      }
      description={isEditing ? t("templates.editTemplateDesc") : t("templates.newTemplateDesc")}
      onOpenChange={(next) => {
        if (!next && !loading) onClose();
      }}
      actions={
        <>
          <IqujiButton disabled={loading} onClick={onClose} variant="secondary">
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton disabled={!canSave} loading={loading} onClick={handleSave}>
            {t("common.save")}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-dialog-editor-layout ops-template-editor">
        <section className="ops-template-editor__left" aria-label={t("templates.basicInfo")}>
          <div className="ops-template-editor__basics">
            <h3 className="ops-template-editor__heading">{t("templates.basicInfo")}</h3>
            <div className="ops-template-editor__fields">
              <IqujiField
                label={t("templates.id")}
                description={isEditing ? t("templates.idLocked") : t("templates.idHelp")}
                error={
                  !isEditing && form.id.trim() && !idValid ? t("templates.idInvalid") : undefined
                }
                required={!isEditing}
              >
                <IqujiInput
                  className="ops-template-editor__id"
                  disabled={isEditing || loading}
                  onChange={(e) => {
                    const id = e.currentTarget.value;
                    setForm((prev) => ({ ...prev, id }));
                  }}
                  placeholder="my-service"
                  value={form.id}
                />
              </IqujiField>

              <IqujiField label={t("common.name")} required>
                <IqujiInput
                  autoFocus={!isEditing}
                  disabled={loading}
                  onChange={(e) => {
                    const name = e.currentTarget.value;
                    setForm((prev) => ({ ...prev, name }));
                  }}
                  placeholder="e.g. Gitea Service"
                  value={form.name}
                />
              </IqujiField>
              <IqujiField label={t("common.description")}>
                <IqujiInput
                  disabled={loading}
                  onChange={(e) => {
                    const description = e.currentTarget.value;
                    setForm((prev) => ({ ...prev, description }));
                  }}
                  placeholder={t("templates.description")}
                  value={form.description}
                />
              </IqujiField>
            </div>
          </div>

          <div aria-hidden="true" className="ops-template-editor__divider" />
          <TemplatePluginsEditor
            value={form.plugins}
            onChange={(plugins) => setForm((prev) => ({ ...prev, plugins }))}
          />
        </section>
        <section className="ops-template-editor__right" aria-label={t("templates.deployConfig")}>
          <div className="ops-template-editor__json-head">
            <h3 className="ops-template-editor__heading">{t("templates.deployConfig")}</h3>
            <p>{t("templates.deployConfigHelp")}</p>
          </div>

          <div className="ops-template-drawer__editor-wrapper">
            <div className="ops-template-drawer__editor-toolbar">
              <div className="ops-template-drawer__editor-status">
                <IqujiTag
                  size="sm"
                  tone={jsonParseResult.ok ? "success" : "danger"}
                  iconStart={
                    <IqujiIcon
                      decorative
                      name={jsonParseResult.ok ? "check" : "circle-alert"}
                      size={12}
                    />
                  }
                >
                  {t(jsonParseResult.ok ? "templates.jsonValid" : "templates.jsonInvalid")}
                </IqujiTag>
              </div>
              <IqujiButton
                compact
                disabled={!jsonParseResult.ok || loading}
                iconStart={<IqujiIcon decorative name="code" size={14} />}
                onClick={handleFormat}
                variant="secondary"
              >
                {t("templates.formatJson")}
              </IqujiButton>
            </div>

            <IqujiTextEditor
              className="ops-dialog-text-editor"
              ariaLabel={t("templates.config")}
              documentKey={form.original ?? "new-template"}
              labels={{
                edit: t("operations.editorEdit"),
                preview: t("operations.editorPreview"),
                format: t("operations.editorFormat"),
                invalid: t("operations.editorInvalid"),
              }}
              onChange={(config) => setForm((prev) => ({ ...prev, config }))}
              preset="json"
              value={form.config}
            />
          </div>

          {jsonParseResult.error ? (
            <div className="ops-template-drawer__json-error">{jsonParseResult.error}</div>
          ) : null}
        </section>
      </div>
    </ExpandableFormDialog>
  );
}
