import {
  IqujiAlert,
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiMultiSelect,
  IqujiTextarea,
} from "@iquji-community/web-component";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useWorkspaceUnloadGuard } from "@/shared/desktop/workspace-interactions";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import {
  createSecretAsset,
  fetchSecretTags,
  SECRET_ASSETS_QUERY_KEY,
  SECRET_TAGS_QUERY_KEY,
} from "./api";
import { SecretCreationSession } from "./secret-creation-session";
import {
  DEV_SECRET_PREVIEW_TAGS_QUERY_KEY,
  mergeDevSecretPreviewTags,
} from "./secret-detail-dev-preview";
import "./secret-create.css";

export function GenericSecretDrawer({
  open,
  initialTagIds,
  onOpenChange,
}: {
  open: boolean;
  initialTagIds?: string[];
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const tags = useQuery({
    queryKey: import.meta.env.DEV ? DEV_SECRET_PREVIEW_TAGS_QUERY_KEY : SECRET_TAGS_QUERY_KEY,
    queryFn: async () => {
      try {
        const result = await fetchSecretTags();
        return { ...result, items: mergeDevSecretPreviewTags(result.items) };
      } catch (error) {
        if (!import.meta.env.DEV) throw error;
        return { items: mergeDevSecretPreviewTags([]) };
      }
    },
  });
  const operation = useConfirmedOperation();
  const creation = useRef(new SecretCreationSession());
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const initialTagIdsRef = useRef(initialTagIds);
  initialTagIdsRef.current = initialTagIds;
  useEffect(() => {
    setValue("");
    if (open) {
      setName("");
      setDescription("");
      setTagIds(initialTagIdsRef.current ?? []);
      creation.current = new SecretCreationSession();
    }
  }, [open]);
  const close = async () => {
    if (saving || operation.isPending) return;
    if (operation.operationId) await operation.cancelPending();
    onOpenChange(false);
  };
  const submit = async () => {
    setSaving(true);
    try {
      const accepted = await creation.current.save({
        label: t("secrets.newSecret"),
        submit: operation.submit,
        create: (requestKey) =>
          createSecretAsset(
            {
              name: name.trim(),
              assetType: "secret",
              secretValue: value,
              description: description.trim(),
              tagIds,
            },
            requestKey,
          ),
      });
      await client.invalidateQueries({ queryKey: SECRET_ASSETS_QUERY_KEY });
      if (accepted) onOpenChange(false);
      return creation.current.receipt;
    } finally {
      setSaving(false);
    }
  };
  const runSubmit = async () => {
    try {
      await submit();
    } catch {
      /* 确认链路展示错误，保留表单及原操作供重试。 */
    }
  };
  const runSubmitRef = useRef(runSubmit);
  runSubmitRef.current = runSubmit;
  const detectedKind =
    value.trim().startsWith("-----BEGIN") && value.includes("PRIVATE KEY")
      ? "ssh"
      : /^(ghp_|glpat-|sk-|eyJ)/.test(value.trim())
        ? "token"
        : undefined;
  const detectedLabel =
    detectedKind === "ssh"
      ? t("secrets.detectedSshKey")
      : detectedKind === "token"
        ? t("secrets.detectedToken")
        : undefined;
  useEffect(() => {
    if (!detectedKind || !tags.data?.items.length) return;
    const tag = tags.data.items.find((item) => {
      const name = item.name.toLowerCase();
      return detectedKind === "ssh" ? name.includes("ssh") : name.includes("token");
    });
    if (!tag) return;
    setTagIds((current) => (current.includes(tag.id) ? current : [...current, tag.id]));
  }, [detectedKind, tags.data?.items]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || (!event.metaKey && !event.ctrlKey)) return;
      event.preventDefault();
      if (
        !name.trim() ||
        !value.trim() ||
        saving ||
        operation.isPending ||
        creation.current.rejected
      ) {
        return;
      }
      void runSubmitRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, name, value, saving, operation.isPending]);
  useWorkspaceUnloadGuard(open && Boolean(name || value || description || tagIds.length));
  useAutomationForm(
    "secret.create",
    open,
    "",
    { name, description },
    { name: setName, description: setDescription, "secret.value": setValue },
    () => void close(),
    submit,
    { manualFields: ["secret.value"], operationReceipt: true },
  );
  const locked = saving || operation.isPending || creation.current.hasAsset;
  return (
    <ExpandableFormDialog
      className="ops-secret-create-dialog"
      expandable
      guide
      open={open}
      width="540px"
      onOpenChange={(next) => {
        if (!next) void close();
      }}
      title={
        <span className="ops-secret-create-title">
          <span>{t("secrets.newSecret")}</span>
          <span className="ops-secret-create-type">CREDENTIAL</span>
        </span>
      }
      description={t("secrets.genericDescription")}
      actions={
        <>
          <span className="ops-secret-create-shortcuts" aria-hidden="true">
            <span>
              <kbd>⌘</kbd>
              <kbd>↵</kbd> {t("common.save")}
            </span>
            <span className="ops-secret-create-shortcuts__separator">·</span>
            <span>
              <kbd>Esc</kbd> {t("common.cancel")}
            </span>
          </span>
          <IqujiButton
            data-ops-guide-command="close"
            variant="secondary"
            disabled={saving || operation.isPending}
            onClick={() => void close()}
          >
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            data-ops-guide-action="secret.create.submit"
            data-ops-guide-command="submit"
            disabled={
              !name.trim() ||
              !value.trim() ||
              saving ||
              operation.isPending ||
              creation.current.rejected
            }
            loading={saving || operation.isPending}
            onClick={() => void runSubmit()}
          >
            {t("common.save")}
          </IqujiButton>
        </>
      }
    >
      <div className="ops-form-stack" data-ops-guide-form="secret.create">
        {creation.current.hasAsset ? (
          <IqujiAlert
            tone="warning"
            title={
              creation.current.rejected ? t("secrets.tokenNotFinished") : t("secrets.tokenSaved")
            }
          >
            {creation.current.rejected
              ? t("secrets.tokenNotFinishedDesc")
              : t("secrets.tokenSavedDesc")}
          </IqujiAlert>
        ) : null}
        <div className="ops-dialog-secret-layout">
          <IqujiField className="ops-secret-create-name" label={t("common.name")} required>
            <IqujiInput
              value={name}
              disabled={locked}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("secrets.createNamePlaceholder")}
              data-ops-guide-field="name"
            />
          </IqujiField>
          <IqujiField
            className="ops-dialog-secret-material"
            label={
              <>
                {t("secrets.credentialValue")}
                {detectedLabel ? (
                  <span className="ops-secret-create-detect">
                    <span aria-hidden="true" />
                    {detectedLabel}
                  </span>
                ) : null}
              </>
            }
            required
          >
            <IqujiTextarea
              value={value}
              disabled={locked}
              onChange={(event) => setValue(event.target.value)}
              placeholder={t("secrets.createValuePlaceholder")}
              rows={7}
              autoComplete="off"
              spellCheck={false}
              data-ops-guide-field="secret.value"
            />
          </IqujiField>
          <div className="ops-secret-create-material-footer">
            <span className="ops-secret-create-format-tags">
              <span>{t("secrets.supportedFormats")}</span>
              <span>SSH Key</span>
              <span>Token</span>
              <span>Password</span>
            </span>
            <span className="ops-secret-create-count">
              {value.length} {t("secrets.characters")}
            </span>
          </div>
          <div className="ops-secret-create-tags">
            <IqujiMultiSelect
              variant="tags"
              emptyLabel={t("common.noOptions")}
              label={t("secrets.tags")}
              placeholder={t("secrets.chooseTags")}
              value={tagIds}
              onChange={setTagIds}
              disabled={locked}
              options={(tags.data?.items ?? []).map((tag) => ({ label: tag.name, value: tag.id }))}
            />
            <span className="ops-secret-create-field-hint">{t("secrets.multiSelectHint")}</span>
          </div>
          <IqujiField className="ops-secret-create-note" label={t("secrets.remark")}>
            <IqujiInput
              value={description}
              disabled={locked}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t("secrets.createRemarkPlaceholder")}
              data-ops-guide-field="description"
            />
          </IqujiField>
        </div>
      </div>
    </ExpandableFormDialog>
  );
}
