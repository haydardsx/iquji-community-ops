import {
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiMultiSelect,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Domain, Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { FieldWithHelp } from "@/shared/ui/field-help";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { createDomain, updateDomain } from "./api";
import { domainUpdateInput, sameDomainServerIds } from "./domain-edit-payload";
import { useEntityEditorGuard } from "./use-entity-editor-guard";

export function DomainDialog({
  open,
  domain,
  domains,
  servers,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  domain?: Domain | null;
  domains: Domain[];
  servers: Server[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [parentDomainId, setParentDomainId] = useState("");
  const [serverIds, setServerIds] = useState<string[]>([]);
  const [original, setOriginal] = useState({
    name: "",
    parentDomainId: "",
    serverIds: [] as string[],
  });
  const initialized = useRef<string | null>(null);
  const notify = useOperationNotice();
  const { t } = useI18n();

  useEffect(() => {
    if (!open) {
      initialized.current = null;
      return;
    }
    const identity = domain?.id ?? "new";
    if (initialized.current === identity) return;
    initialized.current = identity;
    const draft = {
      name: domain?.name ?? "",
      parentDomainId: domain?.parentDomainId ?? "",
      serverIds: domain?.serverIds ?? [],
    };
    setName(draft.name);
    setParentDomainId(draft.parentDomainId);
    setServerIds(draft.serverIds);
    setOriginal(draft);
  }, [open, domain]);

  const mutation = useMutation({
    mutationFn: () => {
      const input = {
        name: name.trim().toLowerCase(),
        parentDomainId,
        serverIds,
      };
      return domain
        ? updateDomain(domain.id, domainUpdateInput(input, original))
        : createDomain(input);
    },
    onSuccess: () => {
      notify(t("domains.saved"));
      onSaved();
      onOpenChange(false);
    },
  });
  useOperationError(mutation.error, t("domains.saveFailed"));
  const guard = useEntityEditorGuard({
    open,
    pending: mutation.isPending,
    dirty:
      name !== original.name ||
      parentDomainId !== original.parentDomainId ||
      !sameDomainServerIds(serverIds, original.serverIds),
    onClose: () => onOpenChange(false),
  });
  const parentOptions = domains
    .filter((item) => item.id !== domain?.id)
    .map((item) => ({ label: item.name, value: item.id }));

  return (
    <>
      <ExpandableFormDialog
        guide
        description={t("certificateWorkspace.domainsDescription")}
        actions={
          <>
            <IqujiButton disabled={mutation.isPending} onClick={guard.close} variant="secondary">
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={name.trim().length === 0 || mutation.isPending}
              loading={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {t("common.save")}
            </IqujiButton>
          </>
        }
        onOpenChange={(next) => {
          if (!next) guard.close();
        }}
        open={open}
        width="500px"
        title={domain ? t("domains.editDomain") : t("domains.createDomain")}
      >
        <div className="ops-form-stack ops-form-reading">
          <IqujiField label={t("domains.fieldDomain")} required>
            <IqujiInput
              autoFocus
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder="app.example.com"
              value={name}
            />
          </IqujiField>
          {parentOptions.length > 0 ? (
            <FieldWithHelp label={t("domains.fieldParent")} help={t("domains.fieldParentDesc")}>
              <IqujiSelect
                onValueChange={(value) => setParentDomainId(value === "none" ? "" : (value ?? ""))}
                options={[{ label: t("domains.parentNone"), value: "none" }, ...parentOptions]}
                value={parentDomainId || "none"}
              />
            </FieldWithHelp>
          ) : null}
          <IqujiMultiSelect
            label={t("domainServer.associatedServers")}
            value={serverIds}
            options={servers.map((server) => ({
              label: `${server.name} · ${server.publicHost || "—"}`,
              value: server.id,
            }))}
            onChange={setServerIds}
            placeholder={t("domainServer.selectServers")}
            emptyLabel={t("common.noOptions")}
            clearLabel={t("domains.clear")}
            searchable
            searchLabel={t("common.search")}
          />
          <p className="ops-muted">{t("domainServer.associationHelp")}</p>
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}
