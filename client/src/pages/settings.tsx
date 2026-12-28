import { useIqujiNotification } from "@iquji-community/web-component";
import { IqujiSettingsLayout } from "@iquji-community/web-component/layouts";
import {
  IqujiSettingsNav,
  type IqujiSettingsNavGroup,
} from "@iquji-community/web-component/patterns";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { AppearanceSettingsSection } from "@/features/settings/AppearanceSettingsSection";
import { AutomationSettings } from "@/features/settings/AutomationSettings";
import { BackupMaintenanceSection } from "@/features/settings/BackupMaintenanceSection";
import { GeneralSettingsSection } from "@/features/settings/GeneralSettingsSection";
import { NetworkProxySection } from "@/features/settings/NetworkProxySection";
import {
  desktopProxySettingsAvailable,
  proxyDraft,
  proxySaveInput,
  readNetworkProxySettings,
  saveNetworkProxySettings,
} from "@/features/settings/network-proxy";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";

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

function proxyErrorMessage(error: unknown, fallback: string) {
  return error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
    ? error.message
    : fallback;
}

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
  const [proxy, setProxy] = useState(() => proxyDraft());
  const proxyAvailable = desktopProxySettingsAvailable();
  const [proxyLoading, setProxyLoading] = useState(true);
  const [proxySaving, setProxySaving] = useState(false);
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [proxySaved, setProxySaved] = useState(false);
  const onReadFailed = useEffectEvent((error: unknown) => {
    setProxyError(proxyErrorMessage(error, t("network.proxyUnavailable")));
  });

  useEffect(() => {
    if (!proxyAvailable) {
      setProxyLoading(false);
      return;
    }
    let active = true;
    readNetworkProxySettings()
      .then((settings) => {
        if (active) setProxy(proxyDraft(settings));
      })
      .catch((error: unknown) => {
        if (active) onReadFailed(error);
      })
      .finally(() => {
        if (active) setProxyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [proxyAvailable]);

  const saveProxy = async () => {
    if (!proxyAvailable || proxyLoading || proxySaving || proxyError) return;
    setProxySaving(true);
    setProxySaved(false);
    try {
      const settings = await saveNetworkProxySettings(proxySaveInput(proxy));
      setProxy(proxyDraft(settings));
      setProxySaved(true);
      notification.open({ title: t("network.proxySaved"), tone: "success" });
    } catch (error) {
      notification.open({
        title: t("network.saveFailed"),
        description: proxyErrorMessage(error, t("common.opFailed")),
        tone: "danger",
        duration: 0,
      });
    } finally {
      setProxySaving(false);
    }
  };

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
          <NetworkProxySection
            draft={proxy}
            available={proxyAvailable}
            loading={proxyLoading}
            saving={proxySaving}
            saved={proxySaved}
            error={proxyError}
            onChange={(patch) => {
              setProxySaved(false);
              setProxy((current) => ({ ...current, ...patch }));
            }}
            onSave={saveProxy}
          />
        ) : null}

        {activeCategory === "backup" ? <BackupMaintenanceSection /> : null}

        {activeCategory === "automation" ? <AutomationSettings /> : null}
      </IqujiSettingsLayout>
    </div>
  );
}
