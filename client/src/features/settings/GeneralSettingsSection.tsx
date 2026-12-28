import {
  IqujiBadge,
  IqujiButton,
  IqujiDiagnosticBanner,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import {
  IqujiSettingsActionRow,
  IqujiSettingsContent,
  IqujiSettingsRow,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import { useQuery } from "@tanstack/react-query";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { fetchLocalConfig } from "./api";
import { ReleaseUpdateRow } from "./ReleaseUpdateRow";
import { SettingsPageTitle } from "./SettingsPageTitle";
import "./general-settings.css";

function ConfigValueRow({ label, value }: { label: string; value: string }) {
  return (
    <IqujiSettingsRow
      label={label}
      control={<RecordSnippet inline alwaysCopy truncateLength={44} label={label} value={value} />}
    />
  );
}

/** 通用设置展示当前控制面的配置和本地服务状态。 */
export function GeneralSettingsSection() {
  const { t } = useI18n();
  const configQuery = useQuery({ queryKey: ["local-config"], queryFn: fetchLocalConfig });
  const healthQuery = useQuery({
    queryKey: ["control-plane-health"],
    queryFn: () => fetchJson<{ ok: boolean }>("health"),
    retry: false,
  });

  const config = configQuery.data?.controlPlane;
  const endpoint = config ? `${config.apiHost}:${config.apiPort}` : "";
  const publicBaseUrl = config?.publicBaseUrl?.trim().replace(/\/+$/u, "") ?? "";
  const showExternalUrl =
    Boolean(publicBaseUrl) &&
    publicBaseUrl !== `http://${endpoint}` &&
    publicBaseUrl !== `https://${endpoint}`;

  const serverTone = healthQuery.isError ? "danger" : healthQuery.data?.ok ? "success" : "neutral";

  return (
    <IqujiSettingsContent
      className="ops-settings-reference ops-general-settings"
      description={t("settings.generalDesc")}
      title={
        <SettingsPageTitle
          root={t("settings.breadcrumbRoot")}
          group={t("settings.breadcrumbPreferences")}
          page={t("settings.breadcrumbGeneral")}
          title={t("settings.general")}
        />
      }
    >
      <IqujiSettingsSection title={t("settings.controlPlaneGroup")}>
        {configQuery.isError ? (
          <div className="ops-settings-banner-slot">
            <IqujiDiagnosticBanner
              action={
                <IqujiButton compact onClick={() => void configQuery.refetch()} variant="secondary">
                  {t("common.retry")}
                </IqujiButton>
              }
              description={errorMessage(configQuery.error, t)}
              title={t("settings.localConfigReadFailed")}
              tone="danger"
            />
          </div>
        ) : configQuery.isLoading ? (
          <div className="ops-settings-loading-slot">
            <IqujiLoadingState label={t("runtime.statusChecking")} />
          </div>
        ) : config ? (
          <>
            <IqujiSettingsRow
              control={
                <IqujiBadge className="ops-general-version" tone="neutral">
                  iQuji Ops {config.version}
                </IqujiBadge>
              }
              label={t("settings.activeVersion")}
            />
            <ConfigValueRow label={t("settings.activeEndpoint")} value={endpoint} />
            {showExternalUrl ? (
              <ConfigValueRow label={t("settings.publicBaseUrl")} value={publicBaseUrl} />
            ) : null}
            <ConfigValueRow
              label={t("settings.activeDataDirectory")}
              value={config.dataDirectory}
            />
          </>
        ) : null}
        <ReleaseUpdateRow />
      </IqujiSettingsSection>

      <IqujiSettingsSection title={t("runtime.panelTitle")}>
        {healthQuery.isError ? (
          <div className="ops-settings-banner-slot">
            <IqujiDiagnosticBanner
              action={
                <IqujiButton
                  compact
                  loading={healthQuery.isFetching}
                  onClick={() => void healthQuery.refetch()}
                  variant="secondary"
                >
                  {t("runtime.btnRecheck")}
                </IqujiButton>
              }
              description={errorMessage(healthQuery.error, t)}
              title={t("runtime.connectFailedAlert")}
              tone="danger"
            />
          </div>
        ) : null}

        <IqujiSettingsActionRow
          action={
            <IqujiButton
              compact
              loading={healthQuery.isFetching}
              onClick={() => void healthQuery.refetch()}
              variant="secondary"
            >
              {t("runtime.btnRecheck")}
            </IqujiButton>
          }
          label={
            <span className="ops-general-service" data-tone={serverTone}>
              iquops-server
            </span>
          }
          value={
            <IqujiBadge className="ops-general-status" tone={serverTone}>
              {serverTone === "success"
                ? t("runtime.statusConnected")
                : healthQuery.isLoading
                  ? t("runtime.statusChecking")
                  : t("runtime.statusUnconfirmed")}
            </IqujiBadge>
          }
        />

        <IqujiSettingsActionRow
          label={<span className="ops-general-service">iquops-worker</span>}
          value={
            <IqujiBadge className="ops-general-status" tone="neutral">
              {t("runtime.workerBadge")}
            </IqujiBadge>
          }
        />
      </IqujiSettingsSection>
    </IqujiSettingsContent>
  );
}
