import {
  IqujiButton,
  IqujiInput,
  IqujiSelect,
  useIqujiNotification,
} from "@iquji-community/web-component";
import { IqujiSettingsLayout } from "@iquji-community/web-component/layouts";
import {
  IqujiSettingsActionRow,
  IqujiSettingsContent,
  IqujiSettingsNav,
  type IqujiSettingsNavGroup,
  IqujiSettingsRow,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import { IqujiIcon, type IqujiIconName } from "@iquji-community/web-icons";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppearanceSettingsSection } from "@/features/settings/AppearanceSettingsSection";
import { AutomationSettings } from "@/features/settings/AutomationSettings";
import { BackupMaintenanceSection } from "@/features/settings/BackupMaintenanceSection";
import { GeneralSettingsSection } from "@/features/settings/GeneralSettingsSection";
import {
  desktopProxySettingsAvailable,
  type NetworkCredentialAction,
  type NetworkProxyMode,
  type NetworkProxySettings,
  readNetworkProxySettings,
  saveNetworkProxySettings,
} from "@/features/settings/network-proxy";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { SettingFieldLabel } from "@/shared/ui/field-help";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";

type SettingsCategory = "automation" | "appearance" | "general" | "network" | "backup";

interface SettingsCategoryConfig {
  id: SettingsCategory;
  labelKey: OpsMessageKey;
  icon: IqujiIconName;
  groupKey: "preferences" | "assets" | "network" | "system" | "integrations";
}

const CATEGORY_DEFS: SettingsCategoryConfig[] = [
  { id: "appearance", labelKey: "settings.appearance", icon: "sun", groupKey: "preferences" },
  { id: "general", labelKey: "settings.general", icon: "settings", groupKey: "preferences" },
  { id: "network", labelKey: "settings.networkProxy", icon: "network", groupKey: "network" },
  {
    id: "backup",
    labelKey: "settings.backupMaintenance",
    icon: "hard-drive-download",
    groupKey: "system",
  },
  {
    id: "automation",
    labelKey: "automation.title",
    icon: "sliders-horizontal",
    groupKey: "integrations",
  },
];

export function SettingsPage() {
  const notification = useIqujiNotification();
  const { t } = useI18n();

  const navigate = useNavigate();
  const categoryHash = useLocation({ select: (location) => location.hash });
  const activeCategory = CATEGORY_DEFS.some((category) => category.id === categoryHash)
    ? (categoryHash as SettingsCategory)
    : "appearance";

  useAutomationScope("settings", "", activeCategory);
  const [searchQuery, setSearchQuery] = useState("");
  const [proxyMode, setProxyMode] = useState<NetworkProxyMode>("direct");
  const [proxyUrl, setProxyUrl] = useState("");
  const [proxyUsername, setProxyUsername] = useState("");
  const [proxyPassword, setProxyPassword] = useState("");
  const [credentialAction, setCredentialAction] = useState<NetworkCredentialAction>("keep");
  const [proxyAvailable, setProxyAvailable] = useState(false);
  const [proxyLoading, setProxyLoading] = useState(true);
  const [proxySaving, setProxySaving] = useState(false);
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [proxySaved, setProxySaved] = useState(false);

  const applyProxySettings = useCallback((settings: NetworkProxySettings) => {
    setProxyMode(settings.mode);
    setProxyUrl(settings.url ?? "");
    setCredentialAction("keep");
    setProxyUsername("");
    setProxyPassword("");
  }, []);

  useEffect(() => {
    const available = desktopProxySettingsAvailable();
    setProxyAvailable(available);
    if (!available) {
      setProxyLoading(false);
      return;
    }
    readNetworkProxySettings()
      .then(applyProxySettings)
      .catch((error: unknown) =>
        setProxyError(error instanceof Error ? error.message : t("network.readFailed")),
      )
      .finally(() => setProxyLoading(false));
  }, [applyProxySettings, t]);

  const saveProxy = async () => {
    if (!proxyAvailable || proxySaving) return;
    setProxySaving(true);
    setProxyError(null);
    setProxySaved(false);
    try {
      const settings = await saveNetworkProxySettings({
        mode: proxyMode,
        url: proxyMode === "manual" ? proxyUrl.trim() : null,
        credentials: {
          action: credentialAction,
          ...(credentialAction === "replace"
            ? { username: proxyUsername, password: proxyPassword }
            : {}),
        },
      });
      applyProxySettings(settings);
      setProxySaved(true);
      notification.open({ title: t("network.proxySaved"), tone: "success" });
    } catch (error) {
      notification.open({
        title: t("network.saveFailed"),
        description: error instanceof Error ? error.message : t("common.opFailed"),
        tone: "danger",
        duration: 0,
      });
    } finally {
      setProxySaving(false);
    }
  };

  const proxyDisabled = !proxyAvailable || proxyLoading || proxySaving;

  const categories = useMemo(() => {
    return CATEGORY_DEFS.map((c) => ({
      ...c,
      label: t(c.labelKey),
    }));
  }, [t]);

  const navGroups = useMemo<IqujiSettingsNavGroup[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    const groupDefs: Array<{
      key: "preferences" | "assets" | "network" | "system" | "integrations";
      label: string;
    }> = [
      { key: "preferences", label: t("settings.groupPreferences") },
      { key: "assets", label: t("settings.groupAssets") },
      { key: "network", label: t("settings.groupNetwork") },
      { key: "system", label: t("settings.groupSystem") },
      { key: "integrations", label: t("settings.groupIntegrations") },
    ];

    return groupDefs.flatMap((group) => {
      const matched = categories.filter(
        (c) => c.groupKey === group.key && (query ? c.label.toLowerCase().includes(query) : true),
      );
      const items = matched.map((category) => ({
        active: activeCategory === category.id,
        icon: <IqujiIcon decorative name={category.icon} />,
        id: category.id,
        key: category.id,
        label: <span data-ops-guide-category={category.id}>{category.label}</span>,
        onSelect: () => void navigate({ to: "/settings", hash: category.id }),
      }));
      return items.length > 0 ? [{ key: group.key, label: group.label, items }] : [];
    });
  }, [activeCategory, categories, searchQuery, t, navigate]);

  return (
    <div className="ops-settings-fullscreen-container" data-ops-tutorial="workspace.settings">
      <IqujiSettingsLayout
        contentClassName="ops-settings-body"
        navigation={
          <IqujiSettingsNav
            emptyLabel={t("settings.emptySearch")}
            groups={navGroups}
            label={t("settings.navLabel")}
            search={{
              label: t("settings.searchLabel"),
              onChange: setSearchQuery,
              placeholder: t("settings.searchPlaceholder"),
              value: searchQuery,
            }}
          />
        }
      >
        {activeCategory === "appearance" ? <AppearanceSettingsSection /> : null}

        {activeCategory === "general" ? <GeneralSettingsSection /> : null}

        {activeCategory === "network" ? (
          <IqujiSettingsContent description={t("network.desc")} title={t("network.proxyTitle")}>
            <IqujiSettingsSection title={t("network.outboundPref")}>
              <IqujiSettingsRow
                label={
                  <SettingFieldLabel
                    label={t("network.proxyMode")}
                    help={t("network.proxyModeDesc")}
                  />
                }
                control={
                  <IqujiSelect<NetworkProxyMode>
                    aria-label={t("network.proxyMode")}
                    disabled={proxyDisabled}
                    onValueChange={(value) => {
                      if (value) {
                        setProxySaved(false);
                        setProxyMode(value);
                        if (value !== "manual" && credentialAction === "replace") {
                          setCredentialAction("keep");
                        }
                      }
                    }}
                    options={[
                      { label: t("network.proxyDirect"), value: "direct" },
                      { label: t("network.proxySystem"), value: "system" },
                      { label: `${t("network.proxyManual")} (HTTP/SOCKS5)`, value: "manual" },
                    ]}
                    value={proxyMode}
                  />
                }
              />

              {proxyMode === "manual" ? (
                <>
                  <IqujiSettingsRow
                    label={t("network.proxyServer")}
                    control={
                      <IqujiInput
                        aria-label={t("network.proxyServer")}
                        disabled={proxyDisabled}
                        onChange={(event) => {
                          setProxySaved(false);
                          setProxyUrl(event.target.value);
                        }}
                        placeholder="http://127.0.0.1:7890"
                        value={proxyUrl}
                      />
                    }
                  />
                  <IqujiSettingsRow
                    label={
                      <SettingFieldLabel
                        label={t("network.proxyAuth")}
                        help={t("network.proxyAuthDesc")}
                      />
                    }
                    control={
                      <IqujiSelect<NetworkCredentialAction>
                        aria-label={t("network.proxyAuth")}
                        disabled={proxyDisabled}
                        onValueChange={(value) => {
                          if (value) {
                            setCredentialAction(value);
                            setProxySaved(false);
                          }
                        }}
                        options={[
                          {
                            label: t("network.proxyAuthKeep"),
                            value: "keep",
                          },
                          { label: t("network.proxyAuthReplace"), value: "replace" },
                          { label: t("network.proxyAuthClear"), value: "clear" },
                        ]}
                        value={credentialAction}
                      />
                    }
                  />
                  {credentialAction === "replace" ? (
                    <>
                      <IqujiSettingsRow
                        label={t("network.username")}
                        control={
                          <IqujiInput
                            aria-label={t("network.username")}
                            autoComplete="username"
                            disabled={proxyDisabled}
                            onChange={(event) => {
                              setProxySaved(false);
                              setProxyUsername(event.target.value);
                            }}
                            value={proxyUsername}
                          />
                        }
                      />
                      <IqujiSettingsRow
                        label={t("network.password")}
                        control={
                          <IqujiInput
                            aria-label={t("network.password")}
                            autoComplete="new-password"
                            disabled={proxyDisabled}
                            onChange={(event) => {
                              setProxySaved(false);
                              setProxyPassword(event.target.value);
                            }}
                            type="password"
                            value={proxyPassword}
                          />
                        }
                      />
                    </>
                  ) : null}
                </>
              ) : null}

              <IqujiSettingsActionRow
                label={t("common.save")}
                description={
                  !proxyAvailable
                    ? t("network.proxyUnavailable")
                    : proxySaved
                      ? t("network.proxySaved")
                      : undefined
                }
                action={
                  <IqujiButton
                    compact
                    disabled={proxyDisabled}
                    onClick={saveProxy}
                    variant="primary"
                  >
                    {proxySaving
                      ? t("common.saving")
                      : proxySaved
                        ? t("common.opCompleted")
                        : t("network.saveProxy")}
                  </IqujiButton>
                }
              />
            </IqujiSettingsSection>
            {proxyError ? (
              <RequestErrorNotice title={t("common.opFailed")} message={proxyError} />
            ) : null}
          </IqujiSettingsContent>
        ) : null}

        {activeCategory === "backup" ? <BackupMaintenanceSection /> : null}

        {activeCategory === "automation" ? <AutomationSettings /> : null}
      </IqujiSettingsLayout>
    </div>
  );
}
