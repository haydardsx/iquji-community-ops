import {
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiMultiSelect,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Certificate, Domain, Server } from "@/contracts/types";
import { fetchPluginInstances, pluginQueryKey } from "@/features/plugins/api";
import { useI18n } from "@/shared/i18n";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { FieldHelp, FieldWithHelp } from "@/shared/ui/field-help";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  type CertificateInput,
  createCertificate,
  createDomain,
  updateCertificate,
  updateDomain,
} from "./api";
import { useEntityEditorGuard } from "./use-entity-editor-guard";

export function DomainDialog({
  open,
  domain,
  domains,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  domain?: Domain | null;
  domains: Domain[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [parentDomainId, setParentDomainId] = useState("");
  const [original, setOriginal] = useState({ name: "", parentDomainId: "" });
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
    const draft = { name: domain?.name ?? "", parentDomainId: domain?.parentDomainId ?? "" };
    setName(draft.name);
    setParentDomainId(draft.parentDomainId);
    setOriginal(draft);
  }, [open, domain]);

  const mutation = useMutation({
    mutationFn: () => {
      const input = {
        name: name.trim().toLowerCase(),
        parentDomainId,
      };
      return domain ? updateDomain(domain.id, input) : createDomain(input);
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
    dirty: name !== original.name || parentDomainId !== original.parentDomainId,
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
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}

export function CertificateDialog({
  open,
  certificate,
  domains,
  servers,
  ownerServers = servers,
  initialDomainId,
  initialInstanceId,
  initialServerId,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  certificate?: Certificate | null;
  domains: Domain[];
  servers: Server[];
  ownerServers?: Server[];
  initialDomainId?: string;
  initialInstanceId?: string;
  initialServerId?: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (certificate: Certificate) => void;
}) {
  const [name, setName] = useState("");
  const [domainIds, setDomainIds] = useState<string[]>([]);
  const [serverIds, setServerIds] = useState<string[]>([]);
  const [signingPluginInstanceId, setSigningPluginInstanceId] = useState("");
  const [original, setOriginal] = useState("");
  const initialized = useRef<string | null>(null);
  const plugins = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    enabled: open,
  });
  const notify = useOperationNotice();
  const { t } = useI18n();

  useEffect(() => {
    if (!open) {
      initialized.current = null;
      return;
    }
    const identity = certificate?.id ?? "new";
    if (initialized.current === identity) return;
    initialized.current = identity;
    const nextName = certificate?.name ?? "";
    const nextOwner = certificate?.signingPluginInstanceId ?? initialInstanceId ?? "";
    const nextDomains = certificate
      ? (certificate.domains ?? [])
          .map((host) => domains.find((item) => item.name === host)?.id)
          .filter((id): id is string => Boolean(id))
      : initialDomainId && domains.some((item) => item.id === initialDomainId)
        ? [initialDomainId]
        : [];
    setName(nextName);
    setSigningPluginInstanceId(nextOwner);
    setDomainIds(nextDomains);
    const nextServers =
      initialServerId && servers.some((item) => item.id === initialServerId)
        ? [initialServerId]
        : [];
    setServerIds(nextServers);
    setOriginal(JSON.stringify([nextName, nextDomains, nextServers, nextOwner]));
  }, [open, certificate, domains, initialDomainId, initialInstanceId, initialServerId, servers]);

  const mutation = useMutation({
    mutationFn: () => {
      const hosts = domainIds
        .map((id) => domains.find((item) => item.id === id)?.name)
        .filter((host): host is string => Boolean(host));
      const input: CertificateInput = {
        name: name.trim() || (hosts[0] ?? t("domains.fieldCert")),
        domains: hosts,
        issuer:
          certificate?.issuer === "acme" || (!certificate && signingPluginInstanceId)
            ? "acme"
            : "lets_encrypt",
        challengeType: "http-01",
        signingPluginInstanceId,
        // 编辑时不改网关：签发入口由后端按现有网关集合派生并复用。
        ...(certificate ? {} : { serverIds }),
      };
      return certificate
        ? updateCertificate(certificate.id, input).then((value) => ({ certificate: value }))
        : createCertificate(input);
    },
    onSuccess: (result) => {
      notify(t("domains.certSaved"));
      onSaved(result.certificate);
      onOpenChange(false);
    },
  });
  useOperationError(mutation.error, t("domains.certSaveFailed"));
  const guard = useEntityEditorGuard({
    open,
    pending: mutation.isPending,
    dirty:
      original !== "" &&
      JSON.stringify([name, domainIds, serverIds, signingPluginInstanceId]) !== original,
    onClose: () => onOpenChange(false),
  });
  const owners = (plugins.data?.items ?? []).filter(
    (item) =>
      item.pluginId === "iquops-cert" &&
      (item.status === "running" || item.id === signingPluginInstanceId),
  );
  const canSubmit =
    domainIds.length > 0 &&
    !mutation.isPending &&
    (Boolean(certificate) ||
      (serverIds.length > 0 &&
        owners.some((item) => item.id === signingPluginInstanceId && item.status === "running")));

  return (
    <>
      <ExpandableFormDialog
        guide
        description={t("certificateWorkspace.editorDescription")}
        headerActions={
          <FieldHelp
            label={certificate ? t("domains.editCert") : t("domains.applyCert")}
            help={[t("domains.certNotice"), certificate && t("domains.gatewayHint")]
              .filter(Boolean)
              .join(" ")}
          />
        }
        actions={
          <>
            <IqujiButton disabled={mutation.isPending} onClick={guard.close} variant="secondary">
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              disabled={!canSubmit}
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
        width="560px"
        title={certificate ? t("domains.editCert") : t("domains.applyCert")}
      >
        <div className="ops-form-stack ops-form-reading">
          <IqujiField label={t("domains.certNameField")}>
            <IqujiInput
              autoFocus
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder={t("domains.certNamePlaceholder")}
              value={name}
            />
          </IqujiField>
          <IqujiMultiSelect
            emptyLabel={t("common.noOptions")}
            clearLabel={t("domains.clear")}
            label={t("domains.domainsForHttps")}
            onChange={setDomainIds}
            options={domains.map((item) => ({ label: item.name, value: item.id }))}
            placeholder={t("domains.selectDomains")}
            searchable
            searchLabel={t("common.search")}
            value={domainIds}
          />
          {domains.length === 0 ? (
            <p className="ops-muted" role="status">
              {t("certificateWorkspace.noDomains")}
            </p>
          ) : null}
          <IqujiField label={t("domains.signingOwner")}>
            <IqujiSelect
              data-control-id="certificate-signing-owner"
              disabled={Boolean(certificate?.signingOwnerId || certificate?.signingReleasedAt)}
              value={signingPluginInstanceId || (certificate ? "legacy" : null)}
              placeholder={t("certificateWorkspace.selectOwner")}
              onValueChange={(value) =>
                setSigningPluginInstanceId(value === "legacy" ? "" : (value ?? ""))
              }
              options={[
                ...(signingPluginInstanceId &&
                !owners.some((item) => item.id === signingPluginInstanceId)
                  ? [
                      {
                        label: t("certificateWorkspace.unavailableOwner"),
                        value: signingPluginInstanceId,
                      },
                    ]
                  : []),
                ...(certificate && !certificate.signingPluginInstanceId
                  ? [{ label: t("domains.signingOwnerLegacy"), value: "legacy" }]
                  : []),
                ...owners.map((item) => ({
                  label: `${ownerServers.find((server) => server.id === item.serverId)?.name ?? item.serverId} · ${item.version}`,
                  value: item.id,
                })),
              ]}
            />
          </IqujiField>
          <p className="ops-muted">
            {t(certificate ? "domains.signingOwnerHint" : "certificateWorkspace.ownerHint")}
          </p>
          {!certificate && !plugins.isPending && owners.length === 0 ? (
            <p className="ops-muted" role="status">
              {t("certificateWorkspace.noOwner")}
            </p>
          ) : null}
          {!certificate && (
            <IqujiMultiSelect
              emptyLabel={t("common.noOptions")}
              clearLabel={t("domains.clear")}
              label={t("domains.validateGateway")}
              onChange={setServerIds}
              options={servers.map((item) => ({ label: item.name, value: item.id }))}
              placeholder={t("certificateWorkspace.gatewayPlaceholder")}
              searchable
              searchLabel={t("common.search")}
              value={serverIds}
            />
          )}
          {!certificate && servers.length === 0 ? (
            <p className="ops-muted" role="status">
              {t("certificateWorkspace.noGateway")}
            </p>
          ) : null}
        </div>
      </ExpandableFormDialog>
      {guard.confirmation}
    </>
  );
}
