import { IqujiBadge, IqujiButton, IqujiLoadingState } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { workspacePages } from "@/contracts/pages";
import type { Certificate } from "@/contracts/types";
import { fetchCertificates, fetchDomainServers } from "@/features/domains/api";
import {
  certificateExpiryLabel,
  certificateStatusLabel,
  certificateStatusTone,
} from "@/features/domains/domain-model";
import { AssetOverviewSection } from "@/features/projects/AssetOverviewSection";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { fetchPluginInstances, pluginQueryKey } from "./api";
import { CertificateAccountDetails } from "./CertificateAccountDetails";
import { CertificateAccountInstances } from "./CertificateAccountInstances";
import { certificateAccountProvider } from "./certificate-account-display";
import { PluginWorkspaceEmpty } from "./PluginWorkspaceEmpty";
import "@/features/projects/asset-overview.css";

export function LegacyCertificateAccount({ instanceId }: { instanceId?: string }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const plugins = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const servers = useQuery({ queryKey: ["servers"], queryFn: fetchDomainServers });
  const certificates = useQuery({
    queryKey: ["certificates"],
    queryFn: fetchCertificates,
    refetchInterval: 5000,
  });
  const instance = plugins.data?.items.find(
    (item) => item.pluginId === "iquops-cert" && item.id === instanceId,
  );
  const owned = (certificates.data?.items ?? []).filter(
    (certificate) => certificate.signingPluginInstanceId === instance?.id,
  );
  useAutomationScope("certificate-account", instance?.id ?? "", "accounts", undefined, undefined, {
    ready: plugins.isSuccess && Boolean(instance),
    serverId: instance?.serverId ?? "",
    instanceId: instance?.id ?? "",
  });
  const failure = plugins.error ?? servers.error ?? certificates.error;
  if (plugins.isPending) return <IqujiLoadingState label={t("common.loading")} />;
  if (!instance)
    return (
      <section className="ops-plugin-records">
        {failure ? (
          <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
        ) : null}
        <PluginWorkspaceEmpty
          icon="shield"
          title={t(
            instanceId
              ? "certificateWorkspace.unavailableOwner"
              : "certificateSidebar.selectAccount",
          )}
          body={t(
            instanceId
              ? "certificateWorkspace.unavailableOwnerBody"
              : "certificateSidebar.selectAccountHint",
          )}
        />
      </section>
    );
  const technicalFields: [string, string][] = [
    [
      t("certificateSidebar.issuancePermission"),
      t(
        instance.permissions.includes("certificate-request")
          ? "certificateSidebar.granted"
          : "certificateSidebar.notGranted",
      ),
    ],
  ];
  if (instance.config.eabEnabled === true) {
    const complete = ["eab-kid", "eab-hmac-key"].every((name) =>
      instance.hostBindings?.some((binding) => binding.name === name && binding.secretRef),
    );
    technicalFields.push([
      t("certificateAccount.eabCredentials"),
      t(complete ? "certificateWorkspace.configured" : "certificateWorkspace.incomplete"),
    ]);
  }
  const columns: IqujiDataTableColumn<Certificate>[] = [
    {
      id: "name",
      header: t("domains.colCertName"),
      cell: ({ row }) => (
        <div className="ops-asset-table-name">
          <strong>{row.original.name}</strong>
          <small>{(row.original.domains ?? []).join(" · ")}</small>
        </div>
      ),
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
      id: "expiresAt",
      header: t("certificateWorkspace.validity"),
      cell: ({ row }) => certificateExpiryLabel(row.original.expiresAt, undefined, t, locale),
    },
  ];
  return (
    <section
      className="ops-plugin-records ops-certificate-account-page"
      data-ops-guide-instance={instance.id}
    >
      <header className="ops-plugin-records-header">
        <div className="ops-plugin-records-heading">
          <h1>{certificateAccountProvider(instance, t)}</h1>
          <IqujiBadge tone="neutral">{t("certificateAccount.legacyShort")}</IqujiBadge>
        </div>
        <div className="ops-plugin-records-actions">
          <IqujiButton
            compact
            variant="secondary"
            iconStart={<IqujiIcon decorative name="pencil" size={16} />}
            onClick={() =>
              void navigate({
                to: workspacePages.plugins.path,
                search: {
                  pluginId: "iquops-cert",
                  tab: "accounts",
                  instanceId: instance.id,
                  serverId: instance.serverId,
                  drawer: "install",
                },
              })
            }
          >
            {t("certificateSidebar.configure")}
          </IqujiButton>
        </div>
      </header>
      {failure ? (
        <RequestErrorNotice title={t("common.opFailed")} message={errorMessage(failure, t)} />
      ) : null}
      <CertificateAccountDetails
        account={instance}
        title={certificateAccountProvider(instance, t)}
        technicalFields={technicalFields}
      />
      <AssetOverviewSection title={t("certificateAccount.instances")} count={1}>
        <CertificateAccountInstances instances={[instance]} servers={servers.data?.items ?? []} />
      </AssetOverviewSection>
      <AssetOverviewSection title={t("certificateSidebar.certificates")} count={owned.length}>
        {certificates.isPending ? (
          <IqujiLoadingState label={t("common.loading")} />
        ) : owned.length ? (
          <IqujiDataTable
            columns={columns}
            data={owned}
            rowKey={(row) => row.id}
            busy={certificates.isPending}
            label={t("certificateSidebar.certificates")}
            onRowClick={(certificate) =>
              void navigate({
                to: workspacePages.plugins.path,
                search: {
                  pluginId: "iquops-cert",
                  tab: "certificates",
                  certificateId: certificate.id,
                  instanceId: instance.id,
                },
              })
            }
          />
        ) : (
          <PluginWorkspaceEmpty
            icon="shield"
            title={t("certificateSidebar.noCertificates")}
            body={t("certificateSidebar.certificatesHint")}
            action={
              <IqujiButton
                compact
                variant="secondary"
                onClick={() =>
                  void navigate({
                    to: workspacePages.plugins.path,
                    search: {
                      pluginId: "iquops-cert",
                      tab: "certificates",
                      instanceId: instance.id,
                    },
                  })
                }
              >
                {t("certificateWorkspace.viewCertificates")}
              </IqujiButton>
            }
          />
        )}
      </AssetOverviewSection>
    </section>
  );
}
