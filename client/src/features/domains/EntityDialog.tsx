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
import { FieldHelp } from "@/shared/ui/field-help";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { type CertificateInput, createCertificate, updateCertificate } from "./api";
import { useEntityEditorGuard } from "./use-entity-editor-guard";
import "@/features/plugins/certificate-forms.css";

export function CertificateDialog({
  open,
  certificate,
  domains,
  servers,
  gatewayReady,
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
  gatewayReady?: boolean;
  initialDomainId?: string;
  initialInstanceId?: string;
  initialServerId?: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (certificate: Certificate) => void;
}) {
  const [name, setName] = useState("");
  const [domainIds, setDomainIds] = useState<string[]>([]);
  const server = servers.find((item) => item.id === initialServerId);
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
    setOriginal(JSON.stringify([nextName, nextDomains, initialServerId, nextOwner]));
  }, [open, certificate, domains, initialDomainId, initialInstanceId, initialServerId]);

  const outsideScope = (certificate?.domains ?? []).filter(
    (host) => !domains.some((item) => item.name === host),
  );
  const mutation = useMutation({
    mutationFn: () => {
      const hosts = domainIds
        .map((id) => domains.find((item) => item.id === id)?.name)
        .filter((host): host is string => Boolean(host));
      if (hosts.length !== domainIds.length) throw Error("DOMAIN_NOT_FOUND");
      const input: CertificateInput = {
        name: name.trim() || (hosts[0] ?? t("domains.fieldCert")),
        domains: outsideScope.length && certificate?.domains ? certificate.domains : hosts,
        issuer: "acme",
        challengeType: "http-01",
        signingPluginInstanceId,
        // 编辑证书时保留创建时选择的 HTTP-01 验证入口。
        ...(certificate ? {} : { serverIds: server ? [server.id] : [] }),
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
      JSON.stringify([name, domainIds, initialServerId, signingPluginInstanceId]) !== original,
    onClose: () => onOpenChange(false),
  });
  const owners = (plugins.data?.items ?? []).filter(
    (item) =>
      item.pluginId === "iquops-cert" &&
      item.serverId === initialServerId &&
      ((item.status === "running" && !item.requiresReauthorization) ||
        item.id === signingPluginInstanceId),
  );
  const canSubmit =
    domainIds.length > 0 &&
    !mutation.isPending &&
    (Boolean(certificate) ||
      (Boolean(server) &&
        owners.some(
          (item) =>
            item.id === signingPluginInstanceId &&
            item.status === "running" &&
            !item.requiresReauthorization,
        )));

  return (
    <>
      <ExpandableFormDialog
        className="ops-certificate-editor-dialog"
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
        <div className="ops-form-stack ops-certificate-editor">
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
            disabled={outsideScope.length > 0 || Boolean(certificate?.signingOwnerId)}
            onChange={setDomainIds}
            options={domains.map((item) => ({ label: item.name, value: item.id }))}
            placeholder={t("domains.selectDomains")}
            searchable
            searchLabel={t("common.search")}
            value={domainIds}
          />
          {outsideScope.length ? (
            <p className="ops-muted">{t("certificateWorkspace.otherDomains")}</p>
          ) : null}
          {domains.length === 0 ? (
            <p className="ops-muted" role="status">
              {t("certificateWorkspace.noDomains")}
            </p>
          ) : null}
          <IqujiField label={t("domains.signingOwner")}>
            <IqujiSelect
              data-control-id="certificate-signing-owner"
              disabled={Boolean(
                certificate?.signingOwnerId ||
                  certificate?.signingReleasedAt ||
                  (certificate &&
                    !owners.some((owner) => owner.id === certificate.signingPluginInstanceId)),
              )}
              value={signingPluginInstanceId || null}
              placeholder={t("certificateWorkspace.selectOwner")}
              onValueChange={(value) => setSigningPluginInstanceId(value ?? "")}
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
                ...owners.map((item) => ({
                  label: `${servers.find((server) => server.id === item.serverId)?.name ?? item.serverId} · ${item.version}`,
                  value: item.id,
                })),
              ]}
            />
          </IqujiField>
          <div className="ops-certificate-form-notice">
            <OpsIcon name="circle-alert" size={14} decorative />
            <p>{t(certificate ? "domains.signingOwnerHint" : "certificateWorkspace.ownerHint")}</p>
          </div>
          {!certificate && !plugins.isPending && owners.length === 0 ? (
            <p className="ops-muted" role="status">
              {t("certificateWorkspace.noOwner")}
            </p>
          ) : null}
          {!certificate && server ? (
            <IqujiField label={t("domains.validateGateway")}>
              <strong>{server.name}</strong>
            </IqujiField>
          ) : null}
          {!certificate && (!server || gatewayReady === false) ? (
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
