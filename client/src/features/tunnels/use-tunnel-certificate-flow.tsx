import { IqujiButton, IqujiField, IqujiSelect, IqujiTag } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Certificate, Domain, OperationRun, Server } from "@/contracts/types";
import {
  bindDomainCertificate,
  fetchCertificates,
  fetchDomains,
  fetchIngresses,
  fetchResolvers,
} from "@/features/domains/api";
import { CertificateDialog } from "@/features/domains/EntityDialog";
import {
  fetchPluginInstances,
  pluginQueryKey,
  requestPluginOperation,
} from "@/features/plugins/api";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationError } from "@/shared/ui/use-operation-feedback";

function covers(certificate: Certificate, host: string) {
  return certificate.domains?.some(
    (domain) =>
      domain === host ||
      (domain.startsWith("*.") &&
        host.endsWith(domain.slice(1)) &&
        host.split(".").length === domain.split(".").length),
  );
}
function valid(certificate?: Certificate) {
  const expiresAt = Date.parse(certificate?.expiresAt ?? "");
  return certificate?.status === "valid" && Number.isFinite(expiresAt) && expiresAt > Date.now();
}

// 证书编辑使用同一资产组件；主隧道保持挂载，签发任务结束后再明确绑定。
export function useTunnelCertificateFlow(
  open: boolean,
  domains: Domain[],
  servers: Server[],
  serverId: string,
) {
  const { t } = useI18n();
  const client = useQueryClient();
  const operation = useConfirmedOperation();
  const [editorDomain, setEditorDomain] = useState<Domain>();
  const [candidates, setCandidates] = useState<Record<string, string>>({});
  const [requested, setRequested] = useState<Record<string, string>>({});
  const [pendingRequest, setPendingRequest] = useState<Certificate>();
  const runs = useQueries({
    queries: Object.entries(requested).map(([certificateId, operationId]) => ({
      queryKey: ["tunnel-certificate-operation", operationId],
      queryFn: () => fetchJson<OperationRun>(`operations/runs/${encodeURIComponent(operationId)}`),
      enabled: open,
      refetchInterval: (query: { state: { data?: OperationRun } }) =>
        query.state.data && ["succeeded", "failed", "cancelled"].includes(query.state.data.status)
          ? false
          : 3000,
      select: (run: OperationRun) => ({ ...run, certificateId }),
    })),
  });
  const pendingRuns = runs.some(
    (run) => !run.data || !["succeeded", "failed", "cancelled"].includes(run.data.status),
  );
  const terminalRuns = runs
    .flatMap((run) =>
      run.data && ["succeeded", "failed", "cancelled"].includes(run.data.status) ? run.data.id : [],
    )
    .join(",");
  useEffect(() => {
    if (terminalRuns) void client.invalidateQueries({ queryKey: ["certificates"] });
  }, [terminalRuns, client]);
  useEffect(() => {
    if (open) return;
    setCandidates({});
    setRequested({});
    setPendingRequest(undefined);
    setEditorDomain(undefined);
  }, [open]);
  const certificates = useQuery({
    queryKey: ["certificates"],
    queryFn: fetchCertificates,
    enabled: open,
    refetchInterval: open && pendingRuns ? 3000 : false,
  });
  const plugins = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    enabled: open,
  });
  const resolvers = useQuery({
    queryKey: ["resolvers"],
    queryFn: fetchResolvers,
    enabled: open && Boolean(pendingRequest),
  });
  const ingresses = useQuery({
    queryKey: ["ingresses"],
    queryFn: fetchIngresses,
    enabled: open && Boolean(pendingRequest),
  });
  const signingResolver = resolvers.data?.items.find(
    (item) => item.id === pendingRequest?.resolverId,
  );
  const signingIngress = ingresses.data?.items.find(
    (item) => item.id === signingResolver?.ingressId,
  );
  const gatewayIds = [...new Set(signingIngress?.serverIds ?? [])];
  const instance = plugins.data?.items.find(
    (item) =>
      item.pluginId === "iquops-cert" &&
      item.serverId === serverId &&
      item.status === "running" &&
      !item.requiresReauthorization,
  );
  const gatewayReady = plugins.data?.items.some(
    (item) =>
      item.pluginId === "iquops-tinyslb" &&
      item.serverId === serverId &&
      item.status === "running" &&
      !item.requiresReauthorization &&
      item.health?.status === "healthy" &&
      item.config?.driver === "traefik",
  );
  const signingGatewayReady = Boolean(
    resolvers.isSuccess &&
      ingresses.isSuccess &&
      gatewayIds.length === 1 &&
      gatewayIds[0] === serverId &&
      gatewayReady &&
      instance &&
      instance.id === pendingRequest?.signingPluginInstanceId,
  );
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["certificates"] }),
      client.invalidateQueries({ queryKey: ["domains"] }),
    ]);
  const request = useMutation({
    mutationFn: async (certificate: Certificate) => {
      const owner = plugins.data?.items.find(
        (item) => item.id === certificate.signingPluginInstanceId,
      );
      if (!owner || owner.serverId !== serverId || owner.pluginId !== "iquops-cert")
        throw Error("CERTIFICATE_LOCAL_ENTRY_REQUIRED");
      const run = await operation.submit({
        action: "invoke_plugin_action",
        targetKind: "server",
        targetId: owner.serverId,
        label: t("domains.issueCertFor", { name: certificate.name }),
        create: (key) =>
          requestPluginOperation(
            owner.serverId,
            {
              action: "invoke_plugin_action",
              instanceId: owner.id,
              pluginAction: "request",
              arguments: { certificateId: certificate.id },
            },
            key,
          ),
      });
      setRequested((current) => ({ ...current, [certificate.id]: run.id }));
      setPendingRequest(undefined);
      await refresh();
    },
  });
  const bind = useMutation({
    mutationFn: async ({ domain, certificate }: { domain: Domain; certificate: Certificate }) => {
      if (!valid(certificate) || !covers(certificate, domain.name))
        throw Error("CERTIFICATE_NOT_READY");
      const current = (await fetchDomains()).items.find((item) => item.id === domain.id);
      if (!current || (current.certificateId ?? "") !== (domain.certificateId ?? ""))
        throw Error("DOMAIN_CERTIFICATE_BINDING_CHANGED");
      await bindDomainCertificate(domain.id, certificate.id, domain.certificateId ?? "");
      await refresh();
    },
  });
  useOperationError(
    certificates.error ??
      plugins.error ??
      request.error ??
      bind.error ??
      runs.find((run) => run.error)?.error,
    t("tunnels.certificateFailed"),
  );
  const items = certificates.data?.items ?? [];
  const field = (host: string) => {
    const domain = domains.find((item) => item.name === host);
    if (!domain) return null;
    const selectedId = candidates[domain.id] ?? domain.certificateId;
    const certificate = items.find((item) => item.id === selectedId);
    const run = runs.find((item) => item.data?.certificateId === certificate?.id)?.data;
    const waiting = Boolean(
      certificate &&
        requested[certificate.id] &&
        (!run || !["succeeded", "failed", "cancelled"].includes(run.status)),
    );
    const choices = items.filter((item) => covers(item, host));
    const bound = Boolean(
      certificate && certificate.id === domain.certificateId && valid(certificate),
    );
    return (
      <div className="ops-tunnel-certificate-field">
        <IqujiField label={t("domains.fieldCert")}>
          <IqujiSelect
            value={selectedId ?? ""}
            options={[
              { value: "", label: t("tunnels.certificateNone") },
              ...choices.map((item) => ({ value: item.id, label: item.name })),
            ]}
            onValueChange={(value) =>
              setCandidates((current) => ({ ...current, [domain.id]: value ?? "" }))
            }
          />
        </IqujiField>
        <div className="ops-row">
          {bound ? (
            <IqujiTag tone="success" size="sm">
              {t("tunnels.certificateReady")}
            </IqujiTag>
          ) : certificate && valid(certificate) ? (
            <IqujiButton
              compact
              variant="secondary"
              loading={bind.isPending}
              onClick={() => bind.mutate({ domain, certificate })}
            >
              {t("tunnels.useCertificate")}
            </IqujiButton>
          ) : certificate ? (
            <IqujiButton
              compact
              variant="secondary"
              disabled={request.isPending || waiting}
              onClick={() => setPendingRequest(certificate)}
            >
              {t(waiting ? "tunnels.certificatePending" : "domains.issue")}
            </IqujiButton>
          ) : null}
          <IqujiButton compact variant="ghost" onClick={() => setEditorDomain(domain)}>
            {t("domains.applyCert")}
          </IqujiButton>
        </div>
      </div>
    );
  };
  return {
    field,
    overlayOpen: Boolean(editorDomain || pendingRequest),
    ready: (host: string) => {
      const domain = domains.find((item) => item.name === host);
      const certificate = items.find((item) => item.id === domain?.certificateId);
      return valid(certificate) && Boolean(certificate && covers(certificate, host));
    },
    editor: (
      <>
        <CertificateDialog
          open={Boolean(editorDomain)}
          domains={domains.filter((item) => item.serverIds?.includes(serverId))}
          servers={servers.filter((item) => item.id === serverId)}
          initialInstanceId={instance?.id}
          gatewayReady={gatewayReady}
          initialDomainId={editorDomain?.id}
          initialServerId={serverId}
          onOpenChange={(next) => {
            if (!next) setEditorDomain(undefined);
          }}
          onSaved={(certificate) => {
            if (editorDomain)
              setCandidates((current) => ({ ...current, [editorDomain.id]: certificate.id }));
            setEditorDomain(undefined);
            void refresh();
          }}
        />
        <IqujiConfirmDialog
          open={Boolean(pendingRequest)}
          title={t("domains.issue")}
          confirmLabel={t("domains.issue")}
          cancelLabel={t("common.cancel")}
          closeLabel={t("common.close")}
          confirmLoading={request.isPending}
          confirmDisabled={!signingGatewayReady}
          onOpenChange={(next) => {
            if (!next && !request.isPending) setPendingRequest(undefined);
          }}
          onConfirm={() => {
            if (pendingRequest && signingGatewayReady) request.mutate(pendingRequest);
          }}
        >
          <dl className="ops-tunnel-review__facts">
            <div>
              <dt>{t("certificateSidebar.domains")}</dt>
              <dd>{pendingRequest?.domains?.join(", ")}</dd>
            </div>
            <div>
              <dt>{t("certificateSidebar.accounts")}</dt>
              <dd>
                {String(
                  plugins.data?.items.find(
                    (item) => item.id === pendingRequest?.signingPluginInstanceId,
                  )?.config.email ??
                    pendingRequest?.issuer ??
                    "",
                )}
              </dd>
            </div>
            <div>
              <dt>{t("domains.validateGateway")}</dt>
              <dd>
                {gatewayIds.length
                  ? gatewayIds
                      .map((id) => servers.find((item) => item.id === id)?.name ?? id)
                      .join(", ")
                  : t(
                      resolvers.isPending || ingresses.isPending
                        ? "common.loading"
                        : "common.noData",
                    )}
              </dd>
            </div>
          </dl>
          {resolvers.error || ingresses.error ? (
            <RequestErrorNotice
              title={t("tunnels.certificateFailed")}
              message={errorMessage(resolvers.error ?? ingresses.error, t)}
            />
          ) : resolvers.isSuccess && ingresses.isSuccess && !signingGatewayReady ? (
            <RequestErrorNotice
              title={t("tunnels.certificateFailed")}
              message={t(
                !instance
                  ? "certificateWorkspace.noOwner"
                  : !gatewayReady
                    ? "operations.error.CERTIFICATE_GATEWAY_UNAVAILABLE"
                    : "operations.error.CERTIFICATE_LOCAL_ENTRY_REQUIRED",
              )}
            />
          ) : null}
        </IqujiConfirmDialog>
      </>
    ),
  };
}
