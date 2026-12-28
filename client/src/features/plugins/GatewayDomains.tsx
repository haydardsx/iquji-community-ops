import { IqujiButton, IqujiIconButton, IqujiLoadingState } from "@iquji-community/web-component";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Server } from "@/contracts/types";
import { checkDomainDNS, fetchDomains } from "@/features/domains/api";
import { DomainRedirectDialog } from "@/features/domains/DomainRedirectDialog";
import { domainDnsStatus } from "@/features/domains/domain-dns-status";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import "./gateway-domains.css";

/** 关联由 Ops 维护，网关只对本机已关联域名提供跳转操作。 */
export function GatewayDomains({ server }: { server: Server }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [selected, setSelected] = useState("");
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const items = domains.data?.items ?? [];
  const linked = items.filter((item) => item.serverIds?.includes(server.id));
  const checks = useQueries({
    queries: linked.map((domain) => ({
      queryKey: ["domain-dns-check", domain.id],
      queryFn: () => checkDomainDNS(domain.id),
      refetchInterval: 60_000,
    })),
  });
  const source = linked.find((item) => item.id === selected);
  return (
    <>
      <section className="ops-gateway-domains" aria-label={t("domainServer.title")}>
        <header>
          <div>
            <h2>{t("domainServer.title")}</h2>
            <span>{linked.length}</span>
          </div>
          <IqujiButton
            compact
            variant="text"
            onClick={() => void navigate({ to: "/domains", search: {} })}
          >
            {t("domainServer.manage")}
          </IqujiButton>
        </header>
        {domains.isPending && <IqujiLoadingState label={t("common.loading")} />}
        {domains.error && (
          <RequestErrorNotice
            title={t("domains.assetsLoadError")}
            message={errorMessage(domains.error, t)}
          />
        )}
        {domains.isSuccess && !linked.length && (
          <p className="ops-gateway-domains__empty">{t("domainServer.noDomainsCompact")}</p>
        )}
        <div className="ops-gateway-domains__grid">
          {linked.map((domain, index) => {
            const check = checks[index];
            const status = domainDnsStatus(check?.data, server.id, Boolean(check?.error));
            const description = [
              t("slb.configureRedirect"),
              ...status.records,
              ...status.extra,
            ].join(" · ");
            return (
              <div
                key={domain.id}
                className="ops-gateway-domains__cell"
                data-ops-guide-domain={domain.id}
              >
                <IqujiButton
                  variant="ghost"
                  className="ops-gateway-domains__domain"
                  data-state={status.state}
                  title={description}
                  aria-label={`${t("slb.configureRedirect")} ${domain.name}`}
                  disabled={Boolean(
                    domain.redirect?.gatewayServerId &&
                      domain.redirect.gatewayServerId !== server.id,
                  )}
                  onClick={() => setSelected(domain.id)}
                >
                  <span className="ops-gateway-domains__identity">
                    <span className="ops-gateway-domains__dot" aria-hidden="true" />
                    <strong>{domain.name}</strong>
                  </span>
                  <span className="ops-gateway-domains__state">{t(status.label)}</span>
                </IqujiButton>
                <IqujiIconButton
                  variant="secondary"
                  className="ops-gateway-domains__refresh"
                  label={`${t("domainServer.check")} ${domain.name}`}
                  icon={<OpsIcon decorative name="refresh" size={14} strokeWidth={1.85} />}
                  disabled={check?.isFetching}
                  onClick={() => void check?.refetch()}
                />
              </div>
            );
          })}
        </div>
      </section>
      {source && (
        <DomainRedirectDialog
          source={source}
          domains={items}
          servers={[server]}
          onClose={() => setSelected("")}
          onSaved={() => domains.refetch()}
        />
      )}
    </>
  );
}
