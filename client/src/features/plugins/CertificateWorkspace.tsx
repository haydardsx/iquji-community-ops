import { IqujiLoadingState } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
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
} from "@/features/domains/api";
import { CertificateDialog } from "@/features/domains/EntityDialog";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { fetchPluginInstances, pluginQueryKey, requestPluginOperation } from "./api";
import { CertificateAccounts } from "./CertificateAccounts";
import { CertificateDetailDrawer, type CertificatePendingAction } from "./CertificateDetailDrawer";
import { CertificateGrid } from "./CertificateGrid";
import { CertificateInstanceBar } from "./CertificateInstanceBar";
import { CertificateServerLabel } from "./CertificateServerLabel";
import { certificateCoversDomain } from "./certificate-domains";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import { useCertificateWorkspaceScope } from "./use-certificate-workspace-scope";
import "./plugin-catalog.css";
import "./certificate-workspace.css";

type Pending = CertificatePendingAction;
type Props = {
  serverId?: string;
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
    <CertificateAccounts key={props.accountId} accountId={props.accountId} />
  ) : (
    <CertificateList
      key={JSON.stringify([props.serverId, props.instanceId, props.domainId])}
      {...props}
    />
  );
}

function CertificateList({
  instanceId,
  serverId,
  certificateId,
  domainId,
  operationId,
  onSelect,
}: Props) {
  const { t } = useI18n();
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
  const [selectedId, setSelectedId] = useState(certificateId ?? "");
  const [editor, setEditor] = useState<{
    certificate: Certificate | null;
    domainId?: string;
  } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => setSelectedId(certificateId ?? ""), [certificateId]);
  const allCertificates = certificates.data?.items ?? [];
  const allDomains = domains.data?.items ?? [];
  const allServers = servers.data?.items ?? [];
  const allInstances = plugins.data?.items ?? [];
  const owners = allInstances.filter((item) => item.pluginId === "iquops-cert");
  const selectedOwnerInstance = owners.find((item) => item.id === instanceId);
  const requestedDomain = allDomains.find((item) => item.id === domainId);
  const requestedCertificate = allCertificates.find((item) => item.id === certificateId);
  const activeServerId =
    serverId ??
    (domainId || certificateId
      ? allServers.find((server) =>
          allDomains.some(
            (item) =>
              item.serverIds?.includes(server.id) &&
              (!domainId || item.id === requestedDomain?.id) &&
              (!certificateId ||
                Boolean(
                  requestedCertificate && certificateCoversDomain(requestedCertificate, item),
                )),
          ),
        )?.id
      : (selectedOwnerInstance?.serverId ?? allServers[0]?.id));
  const selectedServer = allServers.find((item) => item.id === activeServerId);
  const serverDomains = selectedServer
    ? allDomains.filter((item) => item.serverIds?.includes(selectedServer.id))
    : [];
  const domain = serverDomains.find((item) => item.id === domainId);
  const localOwner = owners.find((item) => item.serverId === selectedServer?.id);
  const instanceReady = Boolean(
    localOwner?.status === "running" && !localOwner.requiresReauthorization,
  );
  const invalidInstance = Boolean(
    instanceId &&
      !plugins.isPending &&
      (!selectedOwnerInstance || (serverId && selectedOwnerInstance.serverId !== serverId)),
  );
  const serverCertificates = allCertificates.filter((certificate) =>
    serverDomains.some((item) => certificateCoversDomain(certificate, item)),
  );
  const ownedCertificates = serverCertificates.filter(
    (item) =>
      (!instanceId || item.signingPluginInstanceId === instanceId) &&
      (!domainId || Boolean(domain && certificateCoversDomain(item, domain))),
  );
  const gatewayReady = allInstances.some(
    (item) =>
      item.pluginId === "iquops-tinyslb" &&
      item.serverId === selectedServer?.id &&
      item.status === "running" &&
      item.health?.status === "healthy" &&
      item.config?.driver === "traefik" &&
      !item.requiresReauthorization,
  );
  const selected = !invalidInstance
    ? ownedCertificates.find((item) => item.id === selectedId)
    : undefined;
  const ownerLabel = (certificate: Certificate) => {
    if (certificate.signingReleasedAt) return t("domains.signingReleased");
    const owner = owners.find((item) => item.id === certificate.signingPluginInstanceId);
    if (!owner) return t("certificateWorkspace.unavailableOwner");
    return (
      <>
        <CertificateServerLabel servers={allServers} id={owner.serverId} />
        {owner.version ? ` · ${owner.version}` : null}
      </>
    );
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
    ready: certificates.isSuccess && domains.isSuccess && servers.isSuccess && plugins.isSuccess,
    available: Boolean(selectedServer) && !invalidInstance,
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
      if (pending.action === "issue" || pending.action === "release") {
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
  const selectedOwner = owners.find((item) => item.id === selected?.signingPluginInstanceId);
  const selectedResolver = (resolvers.data?.items ?? []).find(
    (item) => item.id === selected?.resolverId,
  );
  const selectedIngress = (ingresses.data?.items ?? []).find(
    (item) => item.id === selectedResolver?.ingressId,
  );
  const linkedDomains = selected
    ? serverDomains.filter((item) => certificateCoversDomain(selected, item))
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
  if (!selectedServer) {
    if (queryError)
      return (
        <RequestErrorNotice
          title={t("domains.assetsLoadError")}
          message={errorMessage(queryError, t)}
        />
      );
    if (servers.isPending || domains.isPending || plugins.isPending || certificates.isPending)
      return <IqujiLoadingState label={t("common.loading")} />;
    return (
      <PluginWorkspaceEmpty
        icon="server"
        title={t(
          serverId
            ? "pluginRuntime.serverMissing"
            : allServers.length
              ? "certificateWorkspace.chooseServer"
              : "pluginRuntime.noServers",
        )}
        body={t(
          allServers.length ? "certificateWorkspace.chooseServerHint" : "pluginRuntime.addServer",
        )}
      />
    );
  }
  return (
    <section
      className="ops-plugin-records ops-certificate-workspace"
      data-ops-guide-server={selectedServer.id}
    >
      {!plugins.isPending && !plugins.error && (
        <CertificateInstanceBar
          key={selectedServer.id}
          server={selectedServer}
          instance={localOwner}
        />
      )}
      {instanceReady ? (
        <CertificateGrid
          key={`grid-${selectedServer.id}`}
          serverId={selectedServer.id}
          domains={serverDomains}
          certificates={serverCertificates}
          scoped={ownedCertificates}
          domain={domain}
          instanceId={instanceId}
          owners={owners.map((owner) => ({
            label: [
              allServers.find((server) => server.id === owner.serverId)?.name ?? owner.serverId,
              owner.version,
            ]
              .filter(Boolean)
              .join(" · "),
            value: owner.id,
          }))}
          currentOwner={[selectedServer.name, localOwner?.version].filter(Boolean).join(" · ")}
          pending={domains.isPending || certificates.isPending}
          refreshing={certificates.isFetching || domains.isFetching}
          error={queryError}
          onRefresh={() => void refresh()}
          onSelect={choose}
          onCreate={(domainId) => setEditor({ certificate: null, domainId })}
          issuerLabel={issuerLabel}
          ownerLabel={ownerLabel}
        />
      ) : null}
      <CertificateDetailDrawer
        certificate={operationId ? undefined : selected}
        owner={selectedOwner}
        linkedDomains={linkedDomains}
        boundElsewhere={Boolean(
          selected &&
            allDomains.some(
              (item) =>
                item.certificateId === selected.id && !item.serverIds?.includes(selectedServer.id),
            ),
        )}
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
        domains={serverDomains}
        servers={[selectedServer]}
        gatewayReady={gatewayReady}
        initialDomainId={editor?.domainId ?? domain?.id}
        initialServerId={selectedServer.id}
        initialInstanceId={
          localOwner?.status === "running" && !localOwner.requiresReauthorization
            ? localOwner.id
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        onSaved={(item) => {
          choose(item.id);
          void refresh();
        }}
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
