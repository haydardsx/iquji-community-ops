import { IqujiButton, IqujiIconButton, IqujiInput } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchDomainServers } from "@/features/domains/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import {
  certificateAccountProvider,
  certificateAccountSecondary,
} from "./certificate-account-display";
import { certificateAccountsQueryKey, fetchCertificateAccounts } from "./certificate-accounts-api";
import { pluginInstancePresentation } from "./plugin-instance-presentation";
import "./certificate-sidebar.css";

export type CertificateSidebarSelection = {
  accountId?: string;
  serverId?: string;
  tab: "certificates" | "accounts";
};

/** 证书签发工作区按服务器定位域名与证书，签发账户仍作为独立全局资源。 */
export function CertificateSidebar({
  accountId,
  serverId,
  tab,
  onSelect,
  onCreateAccount,
}: {
  accountId?: string;
  serverId?: string;
  tab?: string;
  onSelect: (selection: CertificateSidebarSelection) => void;
  onCreateAccount: () => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const accounts = useQuery({
    queryKey: certificateAccountsQueryKey,
    queryFn: fetchCertificateAccounts,
    refetchInterval: 2000,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchDomainServers });
  useAutomationScope(
    "certificate-accounts",
    "certificates",
    "accounts",
    undefined,
    { details: { run: (id) => onSelect({ tab: "accounts", accountId: id }) } },
    { ready: accounts.isSuccess },
  );
  const keyword = search.trim().toLowerCase();
  const selectedServerId =
    serverId ?? (tab === "accounts" ? undefined : servers.data?.items[0]?.id);
  const visibleServers = (servers.data?.items ?? []).filter((server) =>
    `${server.name} ${server.publicHost}`.toLowerCase().includes(keyword),
  );
  const visibleAccounts = (accounts.data?.items ?? []).filter((item) =>
    `${item.name} ${certificateAccountProvider(item, t)} ${item.config.email ?? ""}`
      .toLowerCase()
      .includes(keyword),
  );
  const failure = instances.error ?? servers.error ?? accounts.error;
  const pluginInstances = instances.data?.items ?? [];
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
        aria-label={t("certificateSidebar.servers")}
      >
        <header>
          <h3>{t("certificateSidebar.servers")}</h3>
          <span>{servers.data?.items.length ?? 0}</span>
        </header>
        {servers.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={3} />
        ) : (
          visibleServers.map((server) => {
            const instance = pluginInstances.find(
              (item) => item.pluginId === "iquops-cert" && item.serverId === server.id,
            );
            const state = instance && pluginInstancePresentation(instance);
            return (
              <div key={server.id} className="ops-certificate-sidebar__account-row">
                <IqujiButton
                  variant="ghost"
                  className="ops-certificate-sidebar__account"
                  aria-pressed={tab !== "accounts" && selectedServerId === server.id}
                  data-ops-guide-server={server.id}
                  onClick={() => onSelect({ tab: "certificates", serverId: server.id })}
                >
                  <IqujiIcon decorative name="server" size={16} />
                  <span className="ops-certificate-sidebar__account-label">
                    <strong>{server.name}</strong>
                    <span>
                      {instances.isPending
                        ? t("common.loading")
                        : instances.error
                          ? "—"
                          : t(state?.label ?? "certificateSidebar.instanceMissing")}
                    </span>
                  </span>
                </IqujiButton>
                <OperationActivityDot
                  scope={{ serverId: server.id, pluginId: "iquops-cert" }}
                  infrastructure
                />
              </div>
            );
          })
        )}
      </section>
      <section
        className="ops-certificate-sidebar__section"
        aria-label={t("certificateSidebar.accounts")}
        data-ops-guide-action="certificate.accounts"
      >
        <header>
          <h3>{t("certificateSidebar.accounts")}</h3>
          <span>{visibleAccounts.length}</span>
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
        {accounts.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={2} />
        ) : (
          visibleAccounts.map((account) => (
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
          ))
        )}
        {accounts.isSuccess && !visibleAccounts.length ? (
          <p className="ops-certificate-sidebar__hint">
            {t(keyword ? "certificateSidebar.noMatches" : "certificateSidebar.noAccounts")}
          </p>
        ) : null}
      </section>
    </div>
  );
}
