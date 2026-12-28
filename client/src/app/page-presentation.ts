import type { PageID } from "@/contracts/pages";
import type { OpsMessageKey } from "@/shared/i18n";
import type { IqujiIconName } from "@/shared/ui/ops-icon";

/** 工作区页面的导航标题与图标，由壳层和命令面板共用。 */
export const pagePresentation = {
  home: { labelKey: "nav.home", icon: "home" },
  projects: { labelKey: "nav.projects", icon: "folder" },
  servers: { labelKey: "nav.servers", icon: "server" },
  plugins: { labelKey: "pluginWorkspace.title", icon: "boxes" },
  domains: { labelKey: "certificateWorkspace.domainsTitle", icon: "globe" },
  secrets: { labelKey: "settings.secrets", icon: "key-round" },
  "application-templates": { labelKey: "templates.title", icon: "layout-dashboard" },
  settings: { labelKey: "nav.settings", icon: "settings" },
} as const satisfies Record<PageID, { labelKey: OpsMessageKey; icon: IqujiIconName }>;
