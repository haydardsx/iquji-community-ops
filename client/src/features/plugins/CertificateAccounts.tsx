import { IqujiBadge, IqujiButton } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { fetchDomainServers } from "@/features/domains/api";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { OperationHistoryButton } from "@/shared/ui/operation-history";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import { CertificateAccountDetails } from "./CertificateAccountDetails";
import { CertificateAccountDialog } from "./CertificateAccountDialog";
import { CertificateAccountInstances } from "./CertificateAccountInstances";
import {
  certificateAccountsQueryKey,
  deleteCertificateAccount,
  fetchCertificateAccounts,
} from "./certificate-accounts-api";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import "./certificate-account-details.css";

export function CertificateAccounts({ accountId }: { accountId?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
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
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  const operation = useConfirmedOperation();
  const account = accounts.data?.items.find((item) => item.id === accountId);
  const linked = (instances.data?.items ?? []).filter(
    (item) => item.pluginId === "iquops-cert" && item.config.certificateAccountId === accountId,
  );
  const inUse = account?.inUse || linked.length > 0;
  useAutomationScope(
    "certificate-account",
    account?.id ?? "",
    "accounts",
    undefined,
    {
      edit: {
        run: () => {
          if (account) setEdit(true);
        },
      },
      delete: {
        run: () => {
          if (account && !inUse) setRemove(true);
        },
      },
    },
    { ready: accounts.isSuccess && Boolean(account), accountId: account?.id ?? "", inUse },
  );
  const failure = accounts.error ?? instances.error ?? servers.error;
  const deleteAccount = async () => {
    if (!account) return;
    await operation.submit({
      action: "delete_certificate_account",
      targetKind: "certificate_account",
      targetId: account.id,
      label: t("certificateAccount.delete"),
      create: (key) => deleteCertificateAccount(account.id, key),
    });
    setRemove(false);
    await client.invalidateQueries({ queryKey: certificateAccountsQueryKey });
    void navigate({ to: "/plugins", search: { pluginId: "iquops-cert", tab: "accounts" } });
  };
  if (accounts.isPending)
    return <SectionSkeleton label={t("common.loading")} rows={4} columns={2} />;
  if (!account)
    return (
      <section className="ops-plugin-records">
        {failure ? (
          <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
        ) : null}
        <PluginWorkspaceEmpty
          icon="key-round"
          title={t(
            accountId ? "certificateAccount.unavailable" : "certificateSidebar.selectAccount",
          )}
          body={t("certificateAccount.selectHint")}
        />
      </section>
    );
  return (
    <section
      className="ops-plugin-records ops-certificate-account-page"
      data-ops-guide-account={account.id}
      data-ops-guide-account-panel={account.id}
    >
      <header className="ops-plugin-records-header">
        <div className="ops-plugin-records-heading">
          <h1>{account.name}</h1>
          <IqujiBadge tone={inUse ? "info" : "neutral"}>
            {t(inUse ? "certificateAccount.inUse" : "certificateAccount.available")}
          </IqujiBadge>
        </div>
        <div className="ops-plugin-records-actions">
          <OperationHistoryButton
            iconOnly
            scope={{
              pluginId: "iquops-cert",
              targetKind: "certificate_account",
              targetId: account.id,
            }}
          />
          <IqujiButton
            compact
            variant="ghost"
            iconStart={<IqujiIcon decorative name="pencil" size={14} />}
            onClick={() => setEdit(true)}
            data-ops-guide-action="certificate.account.edit"
          >
            {t("common.edit")}
          </IqujiButton>
          <IqujiButton
            compact
            variant="ghost"
            disabled={inUse || operation.isPending}
            onClick={() => setRemove(true)}
            data-ops-guide-action="certificate.account.delete"
          >
            {t("common.delete")}
          </IqujiButton>
        </div>
      </header>
      {failure ? (
        <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
      ) : null}
      <CertificateAccountDetails account={account} />
      <section className="ops-certificate-account-servers">
        <h2>
          {t("certificateAccount.instances")}
          {instances.isSuccess && <small>{linked.length}</small>}
        </h2>
        {instances.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={1} />
        ) : linked.length ? (
          <CertificateAccountInstances instances={linked} servers={servers.data?.items ?? []} />
        ) : !instances.error ? (
          <PluginWorkspaceEmpty
            icon="server"
            title={t("certificateAccount.noInstances")}
            body={t("certificateAccount.noInstancesHint")}
          />
        ) : null}
      </section>
      {edit ? (
        <CertificateAccountDialog account={{ ...account, inUse }} onClose={() => setEdit(false)} />
      ) : null}
      <IqujiConfirmDialog
        open={remove}
        title={t("certificateAccount.delete")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={operation.isPending}
        mandatory={operation.isPending}
        onOpenChange={(open) => {
          if (!operation.isPending) setRemove(open);
        }}
        onConfirm={() => void deleteAccount().catch(() => undefined)}
      >
        {t("certificateAccount.deleteHint", { name: account.name })}
      </IqujiConfirmDialog>
    </section>
  );
}
