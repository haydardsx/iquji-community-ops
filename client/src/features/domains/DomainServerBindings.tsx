import { IqujiButton, IqujiEmptyState, IqujiLoadingState } from "@iquji-community/web-component";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Domain, Server } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { checkDomainDNS, fetchDomains } from "./api";
import { DomainDNSResult } from "./DomainDNSResult";
import "./domain-server-bindings.css";

/** 业务页面只展示所选服务器已关联的域名。关联统一在域名资料页维护。 */
export function DomainServerBindings({
  server,
  renderStatus,
  renderAction,
}: {
  server: Server;
  renderAction?: (domain: Domain) => ReactNode;
  renderStatus?: (domain: Domain) => ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const items = (domains.data?.items ?? []).filter((domain) =>
    domain.serverIds?.includes(server.id),
  );
  const checks = useQueries({
    queries: items.map((domain) => ({
      queryKey: ["domain-dns-check", domain.id],
      queryFn: () => checkDomainDNS(domain.id),
      refetchInterval: 60_000,
    })),
  });
  return (
    <section className="ops-domain-server-bindings">
      <header className="ops-domain-server-bindings__header">
        <h2>{t("domainServer.title")}</h2>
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
      {domains.isSuccess && !items.length && (
        <div className="ops-domain-server-bindings__empty-state" role="status">
          <IqujiEmptyState title={t("domainServer.noDomainsCompact")} />
        </div>
      )}
      {items.map((domain, index) => {
        const check = checks[index];
        return (
          <article
            data-ops-guide-domain={domain.id}
            key={domain.id}
            className="ops-domain-server-bindings__row"
          >
            <div className="ops-domain-server-bindings__identity">
              <strong>{domain.name}</strong>
              {renderStatus?.(domain)}
            </div>
            <DomainDNSResult
              check={check?.data}
              failed={Boolean(check?.error)}
              serverId={server.id}
            />
            <div className="ops-domain-server-bindings__tools">
              <IqujiButton
                compact
                variant="ghost"
                disabled={check?.isFetching}
                onClick={() => void check?.refetch()}
              >
                {t("domainServer.check")}
              </IqujiButton>
              {renderAction?.(domain)}
            </div>
          </article>
        );
      })}
    </section>
  );
}
