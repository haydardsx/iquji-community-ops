import { IqujiButton } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import type { Domain, Server } from "@/contracts/types";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { checkDomainDNS } from "./api";
import { DomainDNSResult } from "./DomainDNSResult";
import "./domain-server-bindings.css";
import "./domain-detail.css";

/** 在域名详情中展示服务器关联与 DNS 核验状态。 */
export function DomainServerBindingDetails({
  domain,
  servers,
}: {
  domain: Domain;
  servers: Server[];
}) {
  const { t } = useI18n();
  const serverIds = domain.serverIds ?? [];
  const check = useQuery({
    queryKey: ["domain-dns-check", domain.id],
    queryFn: () => checkDomainDNS(domain.id),
    enabled: serverIds.length > 0,
    refetchInterval: 60_000,
  });

  const checkAction = (
    <IqujiButton
      compact
      className="ops-domain-detail__check"
      variant="text"
      iconStart={<OpsIcon decorative name="refresh" size={13} />}
      data-ops-guide-domain-check={domain.id}
      disabled={check.isFetching}
      onClick={() => void check.refetch()}
    >
      {t("domainServer.check")}
    </IqujiButton>
  );

  return (
    <section
      className="ops-domain-detail__servers"
      aria-labelledby="ops-domain-server-binding-title"
    >
      <header className="ops-domain-detail__heading">
        <h3 id="ops-domain-server-binding-title">
          <OpsIcon decorative name="server" size={14} strokeWidth={1.75} />
          {t("domainServer.associatedServers")}
        </h3>
        {serverIds.length > 1 ? checkAction : null}
      </header>
      {serverIds.length === 0 ? (
        <p className="ops-domain-detail__empty" role="status">
          {t(servers.length ? "domainServer.noServersLinked" : "domainServer.noServers")}
        </p>
      ) : null}
      {serverIds.map((id) => {
        const server = servers.find((item) => item.id === id);
        return (
          <div className="ops-domain-detail__server" key={id}>
            <div className="ops-domain-detail__identity">
              <strong>
                <svg
                  aria-hidden="true"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5" />
                </svg>
                {server?.name ?? id}
              </strong>
              <code>{server?.publicHost || "—"}</code>
            </div>
            <div className="ops-domain-detail__status">
              <DomainDNSResult check={check.data} serverId={id} failed={Boolean(check.error)} />
              {serverIds.length === 1 ? checkAction : null}
            </div>
          </div>
        );
      })}
      {serverIds.length > 0 && check.error ? (
        <RequestErrorNotice
          title={t("domainServer.checkFailed")}
          message={errorMessage(check.error, t)}
        />
      ) : null}
    </section>
  );
}
