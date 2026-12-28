import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useQueries } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { Certificate, Domain } from "@/contracts/types";
import { checkDomainDNS } from "@/features/domains/api";
import { DomainDNSWarning } from "@/features/domains/DomainDNSResult";
import { domainDnsStatus } from "@/features/domains/domain-dns-status";
import {
  certificateExpiryLabel,
  certificateStatusLabel,
  certificateStatusTone,
} from "@/features/domains/domain-model";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { certificateDomainRows } from "./certificate-domains";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import "@/features/domains/domain-server-bindings.css";

type Labels = {
  issuerLabel: (certificate: Certificate) => string;
  ownerLabel: (certificate: Certificate) => ReactNode;
};

type Props = Labels & {
  serverId: string;
  domains: Domain[];
  certificates: Certificate[];
  scoped: Certificate[];
  domain?: Domain;
  instanceId?: string;
  owners: { label: string; value: string }[];
  currentOwner: ReactNode;
  pending: boolean;
  refreshing: boolean;
  error: unknown;
  onRefresh: () => void;
  onSelect: (id: string) => void;
  onCreate: (domainId?: string) => void;
};

export function CertificateGrid({
  serverId,
  domains,
  certificates,
  scoped,
  domain,
  instanceId,
  owners,
  currentOwner,
  pending,
  refreshing,
  error,
  onRefresh,
  onSelect,
  onCreate,
  issuerLabel,
  ownerLabel,
}: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState("all");
  const checks = useQueries({
    queries: domains.map((item) => ({
      queryKey: ["domain-dns-check", item.id],
      queryFn: () => checkDomainDNS(item.id),
      refetchInterval: 60_000,
    })),
  });
  const byDomain = new Map(domains.map((item, index) => [item.id, checks[index]]));
  const rows = certificateDomainRows(domains, certificates, scoped, search, owner);
  const count = new Set(rows.flatMap((row) => row.visible.map((item) => item.id))).size;
  if (!domains.length && !error && !pending)
    return (
      <PluginWorkspaceEmpty
        icon="globe"
        title={t("domainServer.noDomainsCompact")}
        body={t("certificateWorkspace.noDomains")}
        action={
          <IqujiButton
            compact
            variant="secondary"
            onClick={() => void navigate({ to: "/domains", search: {} })}
          >
            {t("domainServer.manage")}
          </IqujiButton>
        }
      />
    );
  return (
    <section className="ops-certificate-panel">
      <header className="ops-certificate-toolbar">
        <div className="ops-certificate-toolbar__title">
          <h2>{domain?.name ?? t("certificateWorkspace.gridTitle")}</h2>
          {!pending && !error ? (
            <span>{t("certificateWorkspace.gridCount", { count, domains: rows.length })}</span>
          ) : null}
        </div>
        <div className="ops-certificate-toolbar__tools">
          <div className="ops-certificate-toolbar__search">
            <OpsIcon decorative name="search" size={13} />
            <IqujiInput
              type="search"
              value={search}
              aria-label={t("certificateWorkspace.searchCertificates")}
              placeholder={t("certificateWorkspace.searchCertificates")}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          <div className="ops-certificate-toolbar__owner">
            <IqujiSelect
              compact
              value={instanceId || owner}
              disabled={Boolean(instanceId)}
              aria-label={t("certificateWorkspace.owner")}
              onValueChange={(value) => setOwner(value ?? "all")}
              options={[{ label: t("certificateWorkspace.allInstances"), value: "all" }, ...owners]}
            />
          </div>
          <IqujiButton
            compact
            iconStart={<OpsIcon decorative name="plus" size={14} />}
            disabled={Boolean(error) || pending}
            data-ops-guide-action="certificate.create"
            onClick={() => onCreate(domain?.id)}
          >
            {t("domains.applyCert")}
          </IqujiButton>
          <IqujiIconButton
            variant="secondary"
            compact
            label={t("certificateWorkspace.refreshAll")}
            icon={<OpsIcon decorative name="refresh" size={14} />}
            disabled={refreshing || checks.some((check) => check.isFetching)}
            onClick={() => {
              onRefresh();
              for (const check of checks) void check.refetch();
            }}
          />
        </div>
      </header>
      {error ? (
        <RequestErrorNotice title={t("domains.assetsLoadError")} message={errorMessage(error, t)} />
      ) : pending ? (
        <SectionSkeleton label={t("common.loading")} rows={2} columns={2} />
      ) : !rows.length ? (
        <PluginWorkspaceEmpty
          icon="shield"
          title={t("certificateWorkspace.noResults")}
          body={t("certificateWorkspace.noResultsBody")}
          action={
            <IqujiButton
              compact
              variant="secondary"
              onClick={() => {
                setSearch("");
                setOwner("all");
              }}
            >
              {t("certificateWorkspace.clearFilters")}
            </IqujiButton>
          }
        />
      ) : (
        <div className="ops-certificate-grid">
          {rows.map(({ domain: item, visible, primary }) => {
            const check = byDomain.get(item.id);
            const dns = domainDnsStatus(check?.data, serverId, Boolean(check?.error));
            const warning = dns.state === "mismatch" || dns.state === "unresolvable";
            const state = cardState(dns.state, visible[0] ?? primary);
            return (
              <article
                key={item.id}
                data-ops-guide-domain={item.id}
                className="ops-certificate-card"
                data-state={state}
              >
                <header>
                  <IqujiButton
                    className="ops-certificate-card__domain"
                    variant="ghost"
                    aria-label={`${t("domainServer.manage")} · ${item.name}`}
                    title={item.name}
                    onClick={() => void navigate({ to: "/domains", search: { domainId: item.id } })}
                  >
                    <strong>{item.name}</strong>
                    <span>{t(dns.label)}</span>
                  </IqujiButton>
                  <IqujiIconButton
                    compact
                    variant="secondary"
                    icon={<OpsIcon decorative name="refresh" size={14} />}
                    label={`${t("domainServer.check")} · ${item.name}`}
                    disabled={check?.isFetching}
                    onClick={() => void check?.refetch()}
                  />
                </header>
                {warning && <DomainDNSWarning records={dns.records} extra={dns.extra} />}
                {visible.length ? (
                  visible.map((entry) => (
                    <CertificateBody
                      key={entry.id}
                      certificate={entry}
                      issuer={issuerLabel(entry)}
                      owner={ownerLabel(entry)}
                      onOpen={() => onSelect(entry.id)}
                    />
                  ))
                ) : primary ? (
                  <div className="ops-certificate-card__summary">
                    <IqujiBadge tone={certificateStatusTone(primary)}>
                      {certificateStatusLabel(primary, t)}
                    </IqujiBadge>
                  </div>
                ) : (
                  <CertificateBody owner={currentOwner} onOpen={() => onCreate(item.id)} />
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function cardState(dns: ReturnType<typeof domainDnsStatus>["state"], certificate?: Certificate) {
  if (dns !== "matched" && dns !== "checking") return "warning";
  if (!certificate) return "idle";
  if (
    certificate.status !== "valid" ||
    certificate.signingReleasedAt ||
    (certificate.expiresAt && Date.parse(certificate.expiresAt) < Date.now())
  )
    return "warning";
  return dns === "matched" ? "verified" : "idle";
}

function CertificateBody({
  certificate,
  issuer,
  owner,
  onOpen,
}: {
  certificate?: Certificate;
  issuer?: string;
  owner: ReactNode;
  onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const expiry = certificate
    ? certificateExpiryLabel(certificate.expiresAt, undefined, t, locale)
    : "—";
  return (
    <div className="ops-certificate-card__body">
      <div className="ops-certificate-card__heading">
        <IqujiButton
          variant="ghost"
          className="ops-certificate-card__open"
          allowLabelWrap
          aria-label={certificate?.name ?? t("domains.applyCert")}
          onClick={onOpen}
        >
          {certificate?.name ?? t("certificateWorkspace.unbound")}
        </IqujiButton>
        {certificate && (
          <OperationActivityDot scope={{ certificateId: certificate.id }} interactive />
        )}
        <IqujiBadge
          tone={
            certificate
              ? certificate.signingReleasedAt
                ? "warning"
                : certificateStatusTone(certificate)
              : "neutral"
          }
        >
          {certificate
            ? certificateStatusLabel(certificate, t)
            : t("certificateWorkspace.unissued")}
        </IqujiBadge>
      </div>
      <dl>
        <div>
          <dt>{t("certificateWorkspace.issuer")}</dt>
          <dd title={issuer}>{issuer ?? "—"}</dd>
        </div>
        <div>
          <dt>{t("certificateWorkspace.validity")}</dt>
          <dd title={expiry}>{expiry}</dd>
        </div>
        <div>
          <dt>{t("certificateWorkspace.owner")}</dt>
          <dd>{owner}</dd>
        </div>
      </dl>
    </div>
  );
}
