import { IqujiButton, IqujiIconButton, IqujiInput } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchCertificates, fetchDomainServers, fetchDomains } from "@/features/domains/api";
import { DomainTree } from "@/features/domains/DomainTree";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import {
  certificateAccountProvider,
  certificateAccountSecondary,
} from "./certificate-account-display";
import { certificateAccountsQueryKey, fetchCertificateAccounts } from "./certificate-accounts-api";
import { certificateCoversDomain } from "./certificate-domains";
import "./certificate-sidebar.css";

export type CertificateSidebarSelection = {
  accountId?: string;
  domainId?: string;
  instanceId?: string;
  serverId?: string;
  tab: "certificates" | "accounts";
};

export function CertificateSidebar({
  accountId,
  domainId,
  instanceId,
  tab,
  onSelect,
  onCreateAccount,
}: {
  accountId?: string;
  domainId?: string;
  instanceId?: string;
  tab?: string;
  onSelect: (selection: CertificateSidebarSelection) => void;
  onCreateAccount: () => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const savedAccounts = useQuery({
    queryKey: certificateAccountsQueryKey,
    queryFn: fetchCertificateAccounts,
    refetchInterval: 2000,
  });
  useAutomationScope(
    "certificate-accounts",
    "certificates",
    "accounts",
    undefined,
    { details: { run: (id) => onSelect({ tab: "accounts", accountId: id }) } },
    { ready: savedAccounts.isSuccess },
  );
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const certificates = useQuery({ queryKey: ["certificates"], queryFn: fetchCertificates });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchDomainServers });
  const accounts = (instances.data?.items ?? []).filter(
    (item) => item.pluginId === "iquops-cert" && !item.config.certificateAccountId,
  );
  const serverName = (serverId: string) =>
    servers.data?.items.find((server) => server.id === serverId)?.name ?? serverId;
  const keyword = search.trim().toLowerCase();
  const visible = accounts.filter((item) =>
    `${certificateAccountProvider(item, t)} ${item.config.email ?? ""} ${serverName(item.serverId)}`
      .toLowerCase()
      .includes(keyword),
  );
  const visibleSaved = (savedAccounts.data?.items ?? []).filter((item) =>
    `${item.name} ${certificateAccountProvider(item, t)} ${item.config.email ?? ""}`
      .toLowerCase()
      .includes(keyword),
  );
  const failure = domains.error ?? instances.error ?? servers.error ?? savedAccounts.error;
  return (
    <div className="ops-certificate-sidebar">
      <div className="ops-certificate-sidebar__search">
        <IqujiInput
          aria-label={t("certificateSidebar.search")}
          placeholder={t("certificateSidebar.search")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {failure ? (
        <RequestErrorNotice
          title={t("pluginWorkspace.loadFailed")}
          message={errorMessage(failure, t)}
        />
      ) : null}
      <section
        className="ops-certificate-sidebar__section"
        aria-label={t("certificateSidebar.domains")}
      >
        <header>
          <h3>{t("certificateSidebar.domains")}</h3>
          <span>{domains.data?.items.length ?? 0}</span>
        </header>
        <IqujiButton
          variant="ghost"
          className="ops-certificate-sidebar__all"
          aria-pressed={tab !== "accounts" && !domainId && !instanceId}
          onClick={() => onSelect({ tab: "certificates" })}
        >
          <IqujiIcon decorative name="globe" size={16} />
          {t("certificateSidebar.allDomains")}
          <OperationActivityDot
            scope={{ pluginId: "iquops-cert", category: "domain-certificates" }}
          />
        </IqujiButton>
        {domains.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={2} />
        ) : (
          <DomainTree
            domains={domains.data?.items ?? []}
            query={search}
            selectedId={tab !== "accounts" ? domainId : undefined}
            onSelect={(id) => onSelect({ domainId: id, tab: "certificates" })}
            trailing={(domain) => (
              <OperationActivityDot
                interactive
                scopes={[
                  { domainId: domain.id, pluginId: "iquops-cert" },
                  ...(certificates.data?.items ?? [])
                    .filter((certificate) => certificateCoversDomain(certificate, domain))
                    .map((certificate) => ({ certificateId: certificate.id })),
                ]}
              />
            )}
          />
        )}
        {domains.data?.items.length === 0 ? (
          <p className="ops-certificate-sidebar__hint">{t("common.noData")}</p>
        ) : null}
      </section>
      <section
        className="ops-certificate-sidebar__section"
        aria-label={t("certificateSidebar.accounts")}
        data-ops-guide-action="certificate.accounts"
      >
        <header>
          <h3>{t("certificateSidebar.accounts")}</h3>
          <span>{accounts.length + (savedAccounts.data?.items.length ?? 0)}</span>
          <IqujiIconButton
            compact
            variant="ghost"
            className="ops-certificate-sidebar__create"
            label={t("certificateAccount.create")}
            icon={<IqujiIcon decorative name="plus" size={14} />}
            onClick={onCreateAccount}
            data-ops-guide-open="certificate.account.create"
          />
        </header>
        {visibleSaved.map((account) => (
          <div key={account.id} className="ops-certificate-sidebar__account-row">
            <IqujiButton
              variant="ghost"
              className="ops-certificate-sidebar__account"
              aria-pressed={tab === "accounts" && accountId === account.id}
              data-ops-guide-account={account.id}
              onClick={() => onSelect({ tab: "accounts", accountId: account.id })}
            >
              <IqujiIcon decorative name="key-round" size={16} />
              <span className="ops-certificate-sidebar__account-label">
                <strong>{account.name}</strong>
                {certificateAccountSecondary(account, t) ? (
                  <span>{certificateAccountSecondary(account, t)}</span>
                ) : null}
              </span>
            </IqujiButton>
            <OperationActivityDot
              scope={{
                pluginId: "iquops-cert",
                targetKind: "certificate_account",
                targetId: account.id,
              }}
              interactive
            />
          </div>
        ))}
        {instances.isPending || savedAccounts.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={2} />
        ) : (
          visible.map((account) => (
            <div key={account.id} className="ops-certificate-sidebar__account-row">
              <IqujiButton
                variant="ghost"
                className="ops-certificate-sidebar__account"
                aria-pressed={tab === "accounts" && instanceId === account.id}
                data-ops-guide-instance={account.id}
                onClick={() =>
                  onSelect({ tab: "accounts", instanceId: account.id, serverId: account.serverId })
                }
              >
                <IqujiIcon decorative name="key-round" size={16} />
                <span className="ops-certificate-sidebar__account-label">
                  <strong>{certificateAccountProvider(account, t)}</strong>
                  <span>
                    {String(account.config.email ?? "").trim() || serverName(account.serverId)}
                  </span>
                </span>
              </IqujiButton>
              <OperationActivityDot
                scope={{ instanceId: account.id, pluginId: "iquops-cert" }}
                interactive
              />
            </div>
          ))
        )}
        {!instances.isPending &&
        !savedAccounts.isPending &&
        accounts.length + (savedAccounts.data?.items.length ?? 0) > 0 &&
        !visible.length &&
        !visibleSaved.length ? (
          <p className="ops-certificate-sidebar__hint">{t("certificateSidebar.noMatches")}</p>
        ) : null}
      </section>
    </div>
  );
}
