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
  const tags = useQuery({ queryKey: SECRET_TAGS_QUERY_KEY, queryFn: fetchSecretTags });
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
      expandable
      guide
      open={open}
      width="540px"
      onOpenChange={(next) => {
        if (!next) void close();
      }}
      title={t("secrets.newSecret")}
      description={t("secrets.genericDescription")}
      actions={
        <>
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
          <IqujiField label={t("common.name")} required>
            <IqujiInput
              value={name}
              disabled={locked}
              onChange={(event) => setName(event.target.value)}
              data-ops-guide-field="name"
            />
          </IqujiField>
          <IqujiField
            className="ops-dialog-secret-material"
            label={t("secrets.credentialValue")}
            required
          >
            <IqujiTextarea
              value={value}
              disabled={locked}
              onChange={(event) => setValue(event.target.value)}
              rows={7}
              autoComplete="off"
              spellCheck={false}
              data-ops-guide-field="secret.value"
            />
          </IqujiField>
          <IqujiMultiSelect
            emptyLabel={t("common.noOptions")}
            label={t("secrets.tags")}
            placeholder={t("secrets.chooseTags")}
            value={tagIds}
            onChange={setTagIds}
            disabled={locked}
            options={(tags.data?.items ?? []).map((tag) => ({ label: tag.name, value: tag.id }))}
          />
          <IqujiField label={t("secrets.remark")}>
            <IqujiInput
              value={description}
              disabled={locked}
              onChange={(event) => setDescription(event.target.value)}
              data-ops-guide-field="description"
            />
          </IqujiField>
        </div>
      </div>
    </ExpandableFormDialog>
  );
}
