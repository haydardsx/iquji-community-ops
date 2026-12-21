import {
  IqujiButton,
  IqujiDropdownMenu,
  IqujiEmptyState,
  IqujiField,
  IqujiIconButton,
  IqujiInput,
  IqujiLoadingState,
  IqujiSelect,
  IqujiTag,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog, IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { type ApplicationTemplate, fetchApplicationTemplates } from "@/features/projects/api";
import { TemplateInstallDrawer } from "@/features/templates/TemplateInstallDrawer";
import { fetchJson } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { FileSelector } from "@/shared/ui/file-selector";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  ApplicationTemplateDrawer,
  resolveTemplateIcon,
  type TemplateDraft,
} from "./ApplicationTemplateDrawer";
import { extractTemplateSummary, TemplateDetailDialog } from "./TemplateDetailDialog";
import "./ApplicationTemplatesSection.css";

const endpoint = "projects/application-templates";
const queryKey = ["application-templates"];
const emptyConfig = {
  sourceConfig: { provider: "image", image: "" },
  swarmRuntime: { ports: [] },
};

type Preview = { revision: string; count: number; conflicts: string[] };

/** 应用模板目录管理页：以响应式卡片网格呈现模板，并支持详情预览与可伸缩编辑弹窗。 */
export function ApplicationTemplatesSection() {
  const { t } = useI18n();
  const client = useQueryClient();
  const notify = useOperationNotice();
  const catalog = useQuery({ queryKey, queryFn: fetchApplicationTemplates });
  const [installApplication, setInstallApplication] = useState("");
  const [installing, setInstalling] = useState<ApplicationTemplate | null>(null);
  const [viewing, setViewing] = useState<ApplicationTemplate | null>(null);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [deleted, setDeleted] = useState<ApplicationTemplate | null>(null);
  const [importing, setImporting] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ document: unknown; result: Preview } | null>(null);
  const [policy, setPolicy] = useState("skip");

  const openEditor = (item?: ApplicationTemplate) =>
    setDraft({
      original: item?.id ?? null,
      id: item?.id ?? "",
      name: item?.name ?? "",
      description: item?.description ?? "",
      config: JSON.stringify(item?.config ?? emptyConfig, null, 2),
      plugins: item?.plugins ?? [],
    });

  const mutation = useMutation({
    mutationFn: async (
      payload:
        | { action: "save"; item: TemplateDraft }
        | { action: "delete" }
        | { action: "preview" }
        | { action: "import" },
    ) => {
      if (payload.action === "save") {
        const item = {
          id: payload.item.id.trim(),
          name: payload.item.name.trim(),
          description: payload.item.description,
          config: JSON.parse(payload.item.config),
          plugins: payload.item.plugins,
        };
        await fetchJson(payload.item.original ? `${endpoint}/${payload.item.original}` : endpoint, {
          method: payload.item.original ? "PUT" : "POST",
          body: item,
        });
        setDraft(null);
      } else if (payload.action === "delete" && deleted) {
        await fetchJson(`${endpoint}/${deleted.id}`, { method: "DELETE" });
        setDeleted(null);
      } else if (payload.action === "preview" && file) {
        const document: unknown = JSON.parse(await file.text());
        const result = await fetchJson<Preview>(`${endpoint}/import/preview`, {
          method: "POST",
          body: { document },
        });
        setPreview({ document, result });
        return;
      } else if (payload.action === "import" && preview) {
        await fetchJson(`${endpoint}/import/apply`, {
          method: "POST",
          body: { document: preview.document, revision: preview.result.revision, policy },
        });
        setImporting(false);
      } else return;
      await client.invalidateQueries({ queryKey });
      notify(t("common.opCompleted"));
    },
  });

  useOperationError(catalog.error ?? mutation.error, t("common.opFailed"));

  const exporting = () => {
    if (!catalog.data) return;
    const link = document.createElement("a");
    link.download = "application-templates.json";
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(catalog.data, null, 2)], { type: "application/json" }),
    );
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  useAutomationScope(
    "application-templates",
    "",
    "",
    undefined,
    {
      target: { value: installApplication, run: (id: string) => setInstallApplication(id) },
      install: {
        run: (id: string) => {
          const item = catalog.data?.items.find((entry) => entry.id === id);
          if (!item) throw Error("AUTOMATION_OBJECT_DELETED");
          setInstalling(item);
        },
      },
    },
    { ready: !catalog.isPending },
  );

  const allItems = catalog.data?.items ?? [];
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    );
  }, [allItems, search]);

  const headerActions = (
    <div className="ops-row">
      <IqujiButton
        compact
        iconStart={<IqujiIcon name="hard-drive-download" decorative size={14} />}
        onClick={() => {
          setFile(null);
          setPreview(null);
          setPolicy("skip");
          setImporting(true);
        }}
        variant="secondary"
      >
        {t("templates.import")}
      </IqujiButton>
      <IqujiButton
        compact
        disabled={!catalog.data || allItems.length === 0}
        iconStart={<IqujiIcon name="download" decorative size={14} />}
        onClick={exporting}
        variant="secondary"
      >
        {t("templates.export")}
      </IqujiButton>
      <IqujiButton
        compact
        iconStart={<IqujiIcon name="plus" decorative size={14} />}
        onClick={() => openEditor()}
      >
        {t("common.add")}
      </IqujiButton>
    </div>
  );

  return (
    <IqujiSettingsContent
      actions={headerActions}
      description={t("templates.description")}
      title={t("templates.title")}
    >
      <div className="ops-templates-toolbar">
        <div className="ops-templates-toolbar__search">
          <IqujiInput
            aria-label={t("templates.searchPlaceholder")}
            onChange={(e) => setSearch(e.currentTarget.value)}
            placeholder={t("templates.searchPlaceholder")}
            value={search}
          />
        </div>
        <div className="ops-templates-toolbar__stats">
          {search.trim() ? (
            <span>
              {t("templates.filteredBadge", {
                filtered: filteredItems.length,
                total: allItems.length,
              })}
            </span>
          ) : (
            <span>{t("templates.countBadge", { count: allItems.length })}</span>
          )}
        </div>
      </div>

      {catalog.isPending ? <IqujiLoadingState label={t("common.loading")} /> : null}

      {!catalog.isPending && allItems.length === 0 ? (
        <IqujiEmptyState
          action={
            <IqujiButton
              iconStart={<IqujiIcon decorative name="plus" size={14} />}
              onClick={() => openEditor()}
            >
              {t("common.add")}
            </IqujiButton>
          }
          body={t("templates.emptyCatalogDesc")}
          icon={<IqujiIcon decorative name="boxes" size={32} />}
          title={t("templates.emptyCatalog")}
        />
      ) : null}

      {!catalog.isPending && allItems.length > 0 && filteredItems.length === 0 ? (
        <IqujiEmptyState
          action={
            <IqujiButton onClick={() => setSearch("")} variant="secondary">
              {t("templates.clearSearch")}
            </IqujiButton>
          }
          body={t("templates.noMatchDesc")}
          icon={<IqujiIcon decorative name="search" size={28} />}
          title={t("templates.noMatch")}
        />
      ) : null}

      {filteredItems.length ? (
        <div className="ops-templates-grid">
          {filteredItems.map((item) => {
            const summary = extractTemplateSummary(item.config);
            const icon = resolveTemplateIcon(item.id);
            const pluginsCount = item.plugins?.length ?? 0;

            return (
              <article className="ops-template-card" key={item.id}>
                <header className="ops-template-card__top">
                  <div className="ops-template-card__brand">
                    <div className="ops-template-card__icon">
                      <IqujiIcon decorative name={icon} size={18} />
                    </div>
                    <div className="ops-template-card__titles">
                      <h3 className="ops-template-card__name">{item.name}</h3>
                      <code className="ops-template-card__id">{item.id}</code>
                    </div>
                  </div>
                  <IqujiDropdownMenu
                    ariaLabel={t("common.more")}
                    trigger={
                      <IqujiIconButton
                        compact
                        variant="ghost"
                        label={t("common.more")}
                        icon={<IqujiIcon decorative name="more" size={16} />}
                      />
                    }
                    items={[
                      {
                        key: "details",
                        label: t("templates.viewDetails"),
                        icon: <IqujiIcon decorative name="activity" size={15} />,
                        onSelect: () => setViewing(item),
                      },
                      {
                        key: "edit",
                        label: t("common.edit"),
                        icon: <IqujiIcon decorative name="pencil" size={15} />,
                        onSelect: () => openEditor(item),
                      },
                      { kind: "separator", key: "sep" },
                      {
                        key: "delete",
                        label: t("common.delete"),
                        icon: <IqujiIcon decorative name="trash" size={15} />,
                        tone: "danger",
                        onSelect: () => setDeleted(item),
                      },
                    ]}
                  />
                </header>

                <p className="ops-template-card__desc">
                  {item.description || t("templates.noDescription")}
                </p>

                <div className="ops-template-card__tags">
                  {summary.sourceLabel ? (
                    <IqujiTag
                      size="sm"
                      tone="neutral"
                      iconStart={<IqujiIcon decorative name="container" size={11} />}
                    >
                      {summary.sourceLabel}
                    </IqujiTag>
                  ) : null}
                  {summary.portsCount > 0 ? (
                    <IqujiTag size="sm" tone="neutral">
                      {t("templates.portsCount", { count: summary.portsCount })}
                    </IqujiTag>
                  ) : null}
                  {summary.envCount > 0 ? (
                    <IqujiTag size="sm" tone="neutral">
                      {t("templates.variablesCount", { count: summary.envCount })}
                    </IqujiTag>
                  ) : null}
                  {pluginsCount > 0 ? (
                    <IqujiTag size="sm" tone="info">
                      {t("templates.dependenciesCount", { count: pluginsCount })}
                    </IqujiTag>
                  ) : null}
                </div>

                <footer className="ops-template-card__footer">
                  <IqujiButton
                    compact
                    data-ops-guide-action="template.install"
                    data-ops-guide-object={item.id}
                    onClick={() => setInstalling(item)}
                  >
                    {t("templateInstall.install")}
                  </IqujiButton>
                </footer>
              </article>
            );
          })}
        </div>
      ) : null}

      <TemplateDetailDialog
        template={viewing}
        onClose={() => setViewing(null)}
        onEdit={(item) => openEditor(item)}
        onDelete={(item) => setDeleted(item)}
        onInstall={(item) => setInstalling(item)}
      />

      <TemplateInstallDrawer
        initialApplicationId={installApplication}
        template={installing}
        onClose={() => setInstalling(null)}
      />

      <ApplicationTemplateDrawer
        draft={draft}
        loading={mutation.isPending}
        onClose={() => {
          if (!mutation.isPending) setDraft(null);
        }}
        onSave={(savedDraft) => mutation.mutate({ action: "save", item: savedDraft })}
        open={Boolean(draft)}
      />

      <ExpandableFormDialog
        open={importing}
        width="500px"
        onOpenChange={(open) => {
          if (!mutation.isPending) setImporting(open);
        }}
        title={t("templates.import")}
        actions={
          <IqujiButton
            disabled={!file}
            loading={mutation.isPending}
            onClick={() => mutation.mutate(preview ? { action: "import" } : { action: "preview" })}
          >
            {t(preview ? "templates.import" : "templates.preview")}
          </IqujiButton>
        }
      >
        <div className="ops-form-stack">
          <FileSelector
            accept=".json,application/json"
            ariaLabel={t("templates.file")}
            buttonLabel={t("templates.file")}
            disabled={mutation.isPending}
            file={file}
            onFileChange={(next) => {
              setFile(next);
              setPreview(null);
            }}
            placeholder={t("templates.fileHint")}
          />
          {preview ? <p>{t("templates.count", { count: preview.result.count })}</p> : null}
          {preview && preview.result.conflicts.length > 0 ? (
            <IqujiField
              label={t("templates.conflicts", { ids: preview.result.conflicts.join(", ") })}
            >
              <IqujiSelect
                onValueChange={(next) => setPolicy(next ?? "skip")}
                options={["skip", "overwrite"].map((value) => ({
                  value,
                  label: t(value === "skip" ? "templates.skip" : "templates.overwrite"),
                }))}
                value={policy}
              />
            </IqujiField>
          ) : null}
          {preview ? (
            <div>
              <IqujiButton
                compact
                onClick={() => mutation.mutate({ action: "preview" })}
                variant="ghost"
              >
                {t("templates.preview")}
              </IqujiButton>
            </div>
          ) : null}
        </div>
      </ExpandableFormDialog>

      <IqujiConfirmDialog
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLabel={t("common.delete")}
        confirmLoading={mutation.isPending}
        description={t("templates.confirmDelete", { name: deleted?.name ?? "" })}
        onConfirm={() => mutation.mutate({ action: "delete" })}
        onOpenChange={(open) => {
          if (!open) setDeleted(null);
        }}
        open={Boolean(deleted)}
        title={t("common.delete")}
      />
    </IqujiSettingsContent>
  );
}
