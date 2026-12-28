import { IqujiButton, IqujiInput, IqujiRadio, IqujiSelect } from "@iquji-community/web-component";
import {
  IqujiSettingsContent,
  IqujiSettingsRow,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import { useI18n } from "@/shared/i18n";
import { SettingFieldLabel } from "@/shared/ui/field-help";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import type { NetworkCredentialAction, NetworkProxyDraft } from "./network-proxy";
import { SettingsPageTitle } from "./SettingsPageTitle";
import "./network-proxy.css";

interface NetworkProxyProps {
  draft: NetworkProxyDraft;
  available: boolean;
  loading: boolean;
  saving: boolean;
  saved: boolean;
  error: string | null;
  onChange: (patch: Partial<NetworkProxyDraft>) => void;
  onSave: () => void;
}

function isLoopback(value: string) {
  try {
    const { hostname, protocol } = new URL(value);
    return (
      (protocol === "http:" || protocol === "https:") &&
      (hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname))
    );
  } catch {
    return false;
  }
}

function ManualProxyFields({
  draft,
  disabled,
  onChange,
}: Pick<NetworkProxyProps, "draft" | "onChange"> & { disabled: boolean }) {
  const { t } = useI18n();
  return (
    <div className="ops-proxy-fields">
      <IqujiSettingsRow
        label={
          <SettingFieldLabel label={t("network.proxyServer")} help={t("network.proxyServerHelp")} />
        }
        control={
          <div className="ops-proxy-address">
            <OpsIcon decorative name="globe" size={15} />
            <IqujiInput
              aria-label={t("network.proxyServer")}
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => onChange({ url: event.currentTarget.value })}
              placeholder="http://127.0.0.1:7890"
              spellCheck={false}
              type="url"
              value={draft.url}
            />
            {isLoopback(draft.url) ? (
              <span className="ops-proxy-loopback">{t("network.proxyLoopback")}</span>
            ) : null}
          </div>
        }
      />
      <IqujiSettingsRow
        label={
          <SettingFieldLabel label={t("network.proxyAuth")} help={t("network.proxyAuthDesc")} />
        }
        control={
          <IqujiSelect<NetworkCredentialAction>
            aria-label={t("network.proxyAuth")}
            disabled={disabled}
            onValueChange={(value) => {
              if (value) onChange({ credentialAction: value, username: "", password: "" });
            }}
            options={[
              {
                label: draft.hasCredentials ? t("network.proxyAuthKeep") : t("network.proxyNoAuth"),
                value: "keep",
              },
              { label: t("network.proxyCustomAuth"), value: "replace" },
              ...(draft.hasCredentials
                ? [{ label: t("network.proxyAuthClear"), value: "clear" as const }]
                : []),
            ]}
            value={draft.credentialAction}
          />
        }
      />
      {draft.credentialAction === "replace" ? (
        <IqujiSettingsRow
          label={t("network.proxyCredentials")}
          control={
            <div className="ops-proxy-credentials">
              <IqujiInput
                aria-label={t("network.username")}
                autoComplete="username"
                disabled={disabled}
                onChange={(event) => onChange({ username: event.currentTarget.value })}
                placeholder={t("network.username")}
                value={draft.username}
              />
              <IqujiInput
                aria-label={t("network.password")}
                autoComplete="new-password"
                disabled={disabled}
                onChange={(event) => onChange({ password: event.currentTarget.value })}
                placeholder={t("network.password")}
                type="password"
                value={draft.password}
              />
            </div>
          }
        />
      ) : null}
    </div>
  );
}

export function NetworkProxySection({
  draft,
  available,
  loading,
  saving,
  saved,
  error,
  onChange,
  onSave,
}: NetworkProxyProps) {
  const { t } = useI18n();
  const disabled = !available || loading || saving || !!error;
  const modes = [
    {
      value: "direct",
      title: t("network.proxyDirect"),
      description: t("network.directDesc"),
      icon: (
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        >
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
        </svg>
      ),
    },
    {
      value: "system",
      title: t("network.proxySystem"),
      description: t("network.systemDesc"),
      icon: <OpsIcon decorative name="monitor" size={17} />,
    },
    {
      value: "manual",
      title: `${t("network.proxyManual")} (HTTP/HTTPS)`,
      description: t("network.manualDesc"),
      icon: <OpsIcon decorative name="settings" size={17} />,
    },
  ] as const;

  return (
    <IqujiSettingsContent
      className="ops-network-proxy"
      description={t("network.desc")}
      title={
        <SettingsPageTitle
          root={t("settings.breadcrumbRoot")}
          group={t("settings.breadcrumbNetwork")}
          page={t("settings.breadcrumbProxy")}
          title={t("network.proxyTitle")}
        />
      }
    >
      <IqujiSettingsSection
        title={
          <>
            <span aria-hidden="true" className="ops-proxy-index">
              01
            </span>
            {t("network.outboundPref")}
          </>
        }
        actions={t("network.proxyModeDesc")}
      >
        <div className="ops-proxy-options">
          <fieldset className="ops-proxy-modes">
            <legend className="iquji-visually-hidden">{t("network.proxyMode")}</legend>
            {modes.map(({ value, title, description, icon }) => (
              <IqujiRadio
                key={value}
                name="network-proxy-mode"
                className="ops-proxy-mode"
                value={value}
                checked={draft.mode === value && !loading && !error}
                disabled={disabled}
                onChange={() =>
                  onChange({ mode: value, credentialAction: "keep", username: "", password: "" })
                }
                label={
                  <>
                    <span className="ops-proxy-mode-icon">{icon}</span>
                    {title}
                  </>
                }
                description={description}
              />
            ))}
          </fieldset>
          {draft.mode === "manual" ? (
            <ManualProxyFields draft={draft} disabled={disabled} onChange={onChange} />
          ) : null}
        </div>
      </IqujiSettingsSection>
      {error ? <RequestErrorNotice title={t("network.readFailed")} message={error} /> : null}
      <footer className="ops-proxy-footer">
        <span className="ops-proxy-hint" data-active={available && !error && !loading}>
          {loading
            ? t("common.loading")
            : !available || error
              ? t("network.proxyUnavailable")
              : saved
                ? t("network.proxySaved")
                : t("network.proxySaveHint")}
        </span>
        <IqujiButton disabled={disabled} variant="primary" onClick={onSave}>
          {saving ? t("common.saving") : t("network.saveProxy")}
        </IqujiButton>
      </footer>
    </IqujiSettingsContent>
  );
}
