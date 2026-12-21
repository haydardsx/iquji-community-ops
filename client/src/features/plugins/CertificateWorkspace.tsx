import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Certificate } from "@/contracts/types";
import {
  bindDomainCertificate,
  deleteCertificate,
  fetchCertificates,
  fetchDomainServers,
  fetchDomains,
  fetchIngresses,
  fetchResolvers,
  verifyCertificate,
} from "@/features/domains/api";
import {
  certificateExpiryLabel,
  certificateStatusLabel,
  certificateStatusTone,
} from "@/features/domains/domain-model";
import { CertificateDialog } from "@/features/domains/EntityDialog";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { fetchPluginInstances, pluginQueryKey, requestPluginOperation } from "./api";
import { CertificateAccounts } from "./CertificateAccounts";
import { CertificateDetailDrawer, type CertificatePendingAction } from "./CertificateDetailDrawer";
import { certificateCoversDomain } from "./certificate-domains";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import { PluginActionSlot } from "./PluginWorkspaceSlots";
import { useCertificateWorkspaceScope } from "./use-certificate-workspace-scope";
import "./plugin-catalog.css";

type Pending = CertificatePendingAction;
type Props = {
  instanceId?: string;
  accountId?: string;
  certificateId?: string;
  operationId?: string;
  tab?: string;
  domainId?: string;
  onSelect?: (certificateId: string) => void;
};

export function CertificateWorkspace(props: Props) {
  return props.tab === "accounts" ? (
    <CertificateAccounts instanceId={props.instanceId} accountId={props.accountId} />
  ) : (
    <CertificateList key={props.instanceId ?? "all"} {...props} />
  );
}

function CertificateList({ instanceId, certificateId, domainId, operationId, onSelect }: Props) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const notify = useOperationNotice();
  const operation = useConfirmedOperation();
  const certificates = useQuery({
    queryKey: ["certificates"],
    queryFn: fetchCertificates,
    refetchInterval: 5000,
  });
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchDomainServers });
  const plugins = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const resolvers = useQuery({ queryKey: ["resolvers"], queryFn: fetchResolvers });
  const ingresses = useQuery({ queryKey: ["ingresses"], queryFn: fetchIngresses });
  const [search, setSearch] = useState("");
  const [localOwnerFilter, setOwnerFilter] = useState("all");
  const ownerFilter = instanceId || localOwnerFilter;
  const [selectedId, setSelectedId] = useState(certificateId ?? "");
  const [editor, setEditor] = useState<{ certificate: Certificate | null } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => setSelectedId(certificateId ?? ""), [certificateId]);
  const allCertificates = certificates.data?.items ?? [];
  const allDomains = domains.data?.items ?? [];
  const allServers = servers.data?.items ?? [];
  const allInstances = plugins.data?.items ?? [];
  const owners = allInstances.filter((item) => item.pluginId === "iquops-cert");
  const invalidInstance = Boolean(
    instanceId && !plugins.isPending && !owners.some((item) => item.id === instanceId),
  );
  const domain = allDomains.find((item) => item.id === domainId);
  const ownedCertificates = allCertificates.filter(
    (item) =>
      (!instanceId || item.signingPluginInstanceId === instanceId) &&
      (!domainId || Boolean(domain && certificateCoversDomain(item, domain))),
  );
  const gatewayIds = new Set(
    allInstances
      .filter((item) => item.pluginId === "iquops-tinyslb" && item.status === "running")
      .map((item) => item.serverId),
  );
  const gateways = allServers.filter((server) => gatewayIds.has(server.id));
  const selected = !invalidInstance
    ? ownedCertificates.find((item) => item.id === selectedId)
    : undefined;
  const ownerLabel = (certificate: Certificate) => {
    if (certificate.signingReleasedAt) return t("domains.signingReleased");
    if (!certificate.signingPluginInstanceId) return t("certificateWorkspace.legacy");
    const owner = owners.find((item) => item.id === certificate.signingPluginInstanceId);
    return owner
      ? `${allServers.find((server) => server.id === owner.serverId)?.name ?? owner.serverId} · ${owner.version}`
      : t("certificateWorkspace.unavailableOwner");
  };
  const issuerLabel = (certificate: Certificate) => {
    const provider =
      certificate.caProvider ??
      owners.find((item) => item.id === certificate.signingPluginInstanceId)?.config.provider;
    const names: Record<string, string> = {
      letsencrypt: "Let's Encrypt",
      "letsencrypt-staging": t("plugins.certificateStaging"),
      zerossl: "ZeroSSL",
      buypass: "Buypass Go SSL",
      custom: t("plugins.certificateCustom"),
    };
    return (
      names[String(provider)] ?? (certificate.issuer === "lets_encrypt" ? "Let's Encrypt" : "ACME")
    );
  };
  const renewalLabel = (certificate: Certificate) =>
    certificate.signingReleasedAt || certificate.renewalStatus === "stopped"
      ? t("certificateWorkspace.renewalStopped")
      : certificate.renewalStatus === "retrying"
        ? t("certificateWorkspace.renewalRetrying")
        : certificate.renewalStatus === "failed"
          ? t("certificateWorkspace.renewalFailed")
          : certificate.renewalStatus === "managed"
            ? t("certificateWorkspace.renewalManaged")
            : t("certificateWorkspace.renewalPending");
  const visible = ownedCertificates.filter(
    (item) =>
      (ownerFilter === "all" ||
        (ownerFilter === "legacy"
          ? !item.signingPluginInstanceId
          : item.signingPluginInstanceId === ownerFilter)) &&
      `${item.name} ${(item.domains ?? []).join(" ")}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const refresh = () =>
    Promise.all(
      ["certificates", "domains", "resolvers", "ingresses", "project-workspace", "plugins"].map(
        (key) => queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const choose = (id: string) => {
    setSelectedId(id);
    onSelect?.(id);
  };
  useCertificateWorkspaceScope({
    instanceId,
    selectedId: selected?.id,
    certificates: ownedCertificates,
    ready: certificates.isSuccess && plugins.isSuccess,
    available: !invalidInstance,
    onSelect: choose,
  });
  const openAction = (next: Pending) => {
    operation.reset();
    setFailure(null);
    setPending(next);
  };
  const actionLabel = (value: Pending | null) =>
    !value
      ? t("common.confirm")
      : value.action === "issue"
        ? t(value.certificate.status === "valid" ? "domains.reissue" : "domains.issue")
        : value.action === "release"
          ? t("certificateWorkspace.release")
          : value.action === "bind"
            ? t("certificateWorkspace.bind")
            : value.action === "unbind"
              ? t("certificateWorkspace.unbind")
              : t("common.delete");
  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setFailure(null);
    try {
      const certificate = pending.certificate;
      const current = ownedCertificates.find((item) => item.id === certificate.id);
      if (
        invalidInstance ||
        !current ||
        current.signingPluginInstanceId !== certificate.signingPluginInstanceId
      )
        throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
      if (pending.action === "issue" && !certificate.signingPluginInstanceId) {
        await operation.submit({
          action: "verify_certificate",
          targetKind: "certificate",
          targetId: certificate.id,
          label: t("domains.issueCertFor", { name: certificate.name }),
          create: (key) => verifyCertificate(certificate.id, key),
        });
      } else if (pending.action === "issue" || pending.action === "release") {
        const owner = owners.find((item) => item.id === certificate.signingPluginInstanceId);
        if (!owner) throw Error("PLUGIN_INSTANCE_NOT_FOUND");
        await operation.submit({
          action: "invoke_plugin_action",
          targetKind: "server",
          targetId: owner.serverId,
          label: actionLabel(pending),
          create: (key) =>
            requestPluginOperation(
              owner.serverId,
              {
                action: "invoke_plugin_action",
                instanceId: owner.id,
                pluginAction: pending.action === "issue" ? "request" : "release",
                arguments: { certificateId: certificate.id },
              },
              key,
            ),
        });
      } else if (pending.action === "delete") {
        await deleteCertificate(certificate.id);
        choose("");
        notify(t("domains.assetDeleted"));
      } else if (pending.domain) {
        await bindDomainCertificate(
          pending.domain.id,
          pending.action === "bind" ? certificate.id : "",
          pending.domain.certificateId ?? "",
        );
        notify(t("domains.saved"));
      }
      setPending(null);
      await refresh();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  };
  const columns: IqujiDataTableColumn<Certificate>[] = [
    {
      id: "name",
      header: t("domains.colCertName"),
      cell: ({ row }) => (
        <span className="ops-certificate-name">
          <span className="ops-certificate-heading">
            <strong>{row.original.name}</strong>
            <OperationActivityDot scope={{ certificateId: row.original.id }} interactive />
          </span>
          <small>{(row.original.domains ?? []).join(" · ")}</small>
        </span>
      ),
    },
    {
      id: "issuer",
      header: t("certificateWorkspace.issuer"),
      cell: ({ row }) => issuerLabel(row.original),
    },
    {
      id: "status",
      header: t("domains.colStatus"),
      cell: ({ row }) => (
        <IqujiBadge tone={certificateStatusTone(row.original)}>
          {certificateStatusLabel(row.original, t)}
        </IqujiBadge>
      ),
    },
    {
      id: "expiry",
      header: t("certificateWorkspace.validity"),
      cell: ({ row }) => certificateExpiryLabel(row.original.expiresAt, undefined, t, locale),
    },
    {
      id: "owner",
      header: t("certificateWorkspace.owner"),
      cell: ({ row }) => ownerLabel(row.original),
    },
  ];
  const selectedOwner = owners.find((item) => item.id === selected?.signingPluginInstanceId);
  const selectedResolver = (resolvers.data?.items ?? []).find(
    (item) => item.id === selected?.resolverId,
  );
  const selectedIngress = (ingresses.data?.items ?? []).find(
    (item) => item.id === selectedResolver?.ingressId,
  );
  const linkedDomains = selected
    ? allDomains.filter((item) => certificateCoversDomain(selected, item))
    : [];
  const queryError = certificates.error ?? domains.error ?? plugins.error ?? servers.error;
  if (invalidInstance)
    return (
      <section className="ops-plugin-records">
        {plugins.error ? (
          <RequestErrorNotice
            title={t("common.opFailed")}
            message={errorMessage(plugins.error, t)}
          />
        ) : (
          <PluginWorkspaceEmpty
            icon="shield"
            title={t("certificateWorkspace.unavailableOwner")}
            body={t("certificateWorkspace.unavailableOwnerBody")}
          />
        )}
      </section>
    );
  return (
    <section className="ops-plugin-records">
      <PluginActionSlot>
        <IqujiIconButton
          compact
          variant="ghost"
          icon={<IqujiIcon decorative name="plus" />}
          label={t("domains.applyCert")}
          data-ops-guide-action="certificate.create"
          disabled={
            domains.isPending ||
            servers.isPending ||
            plugins.isPending ||
            Boolean(domains.error || servers.error || plugins.error)
          }
          onClick={() => setEditor({ certificate: null })}
        />
      </PluginActionSlot>
      <header className="ops-plugin-records-header">
        <div className="ops-plugin-records-heading">
          <h1>{domain?.name ?? t("certificateWorkspace.title")}</h1>
          <span className="ops-plugin-records-count">
            {t("certificateWorkspace.count", { count: ownedCertificates.length })}
          </span>
        </div>
      </header>
      <div className="ops-plugin-records-toolbar">
        <div className="ops-plugin-records-search">
          <IqujiInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t("certificateWorkspace.searchCertificates")}
            placeholder={t("certificateWorkspace.searchCertificates")}
          />
        </div>
        <div className="ops-plugin-records-filter">
          <IqujiSelect
            value={ownerFilter}
            disabled={Boolean(instanceId)}
            aria-label={t("certificateWorkspace.owner")}
            onValueChange={(value) => setOwnerFilter(value ?? "all")}
            options={[
              { label: t("certificateWorkspace.allInstances"), value: "all" },
              { label: t("certificateWorkspace.legacy"), value: "legacy" },
              ...owners.map((owner) => ({
                label: `${allServers.find((server) => server.id === owner.serverId)?.name ?? owner.serverId} · ${owner.version}`,
                value: owner.id,
              })),
            ]}
          />
        </div>
        <div className="ops-plugin-records-actions">
          <IqujiIconButton
            variant="ghost"
            compact
            label={t("common.refresh")}
            icon={<IqujiIcon decorative name="refresh" size={16} />}
            disabled={certificates.isFetching}
            onClick={() => void refresh()}
          />
        </div>
      </div>
      {queryError ? (
        <RequestErrorNotice
          title={t("domains.assetsLoadError")}
          message={errorMessage(queryError, t)}
        />
      ) : null}
      {certificates.isPending || visible.length ? (
        <IqujiDataTable
          columns={columns}
          data={visible}
          label={t("certificateWorkspace.title")}
          rowKey={(row) => row.id}
          busy={certificates.isPending}
          onRowClick={(row) => choose(row.id)}
        />
      ) : !queryError ? (
        <PluginWorkspaceEmpty
          icon="shield"
          title={t(
            search.trim() || (ownerFilter !== "all" && !instanceId)
              ? "certificateWorkspace.noResults"
              : "certificateWorkspace.empty",
          )}
          body={
            search.trim() || (ownerFilter !== "all" && !instanceId)
              ? t("certificateWorkspace.noResultsBody")
              : domain
                ? t("certificateWorkspace.domainEmptyBody", { name: domain.name })
                : t("certificateWorkspace.emptyBody")
          }
          action={
            search.trim() || (ownerFilter !== "all" && !instanceId) ? (
              <IqujiButton
                compact
                variant="secondary"
                onClick={() => {
                  setSearch("");
                  setOwnerFilter("all");
                }}
              >
                {t("certificateWorkspace.clearFilters")}
              </IqujiButton>
            ) : allDomains.length ? (
              <IqujiButton
                compact
                variant="secondary"
                onClick={() => setEditor({ certificate: null })}
              >
                {t("domains.applyCert")}
              </IqujiButton>
            ) : undefined
          }
        />
      ) : null}
      <CertificateDetailDrawer
        certificate={operationId ? undefined : selected}
        owner={selectedOwner}
        linkedDomains={linkedDomains}
        gatewayServerIds={selectedIngress?.serverIds ?? []}
        allServers={allServers}
        domainsPending={domains.isPending}
        domainsError={domains.error}
        gatewayError={resolvers.error ?? ingresses.error}
        issuerLabel={selected ? issuerLabel(selected) : ""}
        ownerLabel={selected ? ownerLabel(selected) : ""}
        renewalLabel={selected ? renewalLabel(selected) : ""}
        onClose={() => choose("")}
        onEdit={(certificate) => {
          choose("");
          setEditor({ certificate });
        }}
        onAction={openAction}
      />
      <CertificateDialog
        open={editor !== null}
        certificate={editor?.certificate}
        domains={allDomains}
        servers={gateways}
        ownerServers={allServers}
        initialInstanceId={
          ownerFilter !== "all" && ownerFilter !== "legacy" ? ownerFilter : undefined
        }
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        onSaved={() => void refresh()}
      />
      <IqujiConfirmDialog
        open={pending !== null}
        title={actionLabel(pending)}
        confirmLabel={actionLabel(pending)}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={busy}
        onConfirm={() => void confirm()}
        onOpenChange={(open) => {
          if (!open && !busy) void operation.cancelPending().then(() => setPending(null));
        }}
      >
        <p>
          {pending?.certificate.name}
          {pending?.domain ? ` · ${pending.domain.name}` : ""}
        </p>
        {pending?.action === "release" ? (
          <p>{t("certificateWorkspace.releaseDescription")}</p>
        ) : pending?.action === "issue" ? (
          <p>{t("certificateWorkspace.issueDescription")}</p>
        ) : null}
        {failure ? (
          <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
        ) : null}
      </IqujiConfirmDialog>
    </section>
  );
}
