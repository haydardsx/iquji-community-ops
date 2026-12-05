import {
  IqujiDesktopRail,
  type IqujiDesktopRailItem,
  IqujiDesktopWorkbench,
  IqujiDrawer,
  StatusBadge,
} from "@iquji-community/web-component";
import { IqujiIcon, type IqujiIconName } from "@iquji-community/web-icons";
import { useQuery } from "@tanstack/react-query";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { type PageID, workspacePageOrder, workspacePages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import { isTauriDesktop } from "@/shared/desktop/external-url";
import { saveDesktopPreference } from "@/shared/desktop/preferences";
import { type OpsMessageKey, useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { ActionGuideOverlay } from "@/shared/tutorial/ActionGuideOverlay";
import { TutorialMenu, TutorialOverlay } from "@/shared/tutorial/Tutorial";
import { OperationLogHost } from "@/shared/ui/operation-log-drawer";
import { AutomationWindow } from "./AutomationWindow";

const pagePresentation = {
  home: { labelKey: "nav.home", icon: "home" },
  projects: { labelKey: "nav.projects", icon: "folder" },
  servers: { labelKey: "nav.servers", icon: "server" },
  plugins: { labelKey: "pluginWorkspace.title", icon: "boxes" },
  domains: { labelKey: "certificateWorkspace.domainsTitle", icon: "globe" },
  secrets: { labelKey: "settings.secrets", icon: "key-round" },
  "application-templates": { labelKey: "templates.title", icon: "boxes" },
  settings: { labelKey: "nav.settings", icon: "settings" },
} as const satisfies Record<PageID, { labelKey: OpsMessageKey; icon: IqujiIconName }>;

const COLLAPSE_KEY = "iquops.sidebarCollapsed";
const compactQuery = "(max-width: 760px)";
const SidebarHost = createContext<HTMLDivElement | null>(null);

// 侧栏沿用所属页面的查询、表单和路由上下文，由工作台提供实际挂载位置。
export function WorkspaceSidebar({ children }: { children: ReactNode }) {
  const host = useContext(SidebarHost);
  return host ? createPortal(children, host) : null;
}

function subscribeWidth(onChange: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function ShellLayout() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const health = useQuery({
    queryKey: ["control-plane-health"],
    queryFn: () => fetchJson<{ ok: boolean }>("health"),
    retry: false,
    refetchInterval: 30_000,
  });
  const healthy = !health.isError && health.data?.ok;
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [sidebarHost, setSidebarHost] = useState<HTMLDivElement | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readCollapsed);
  const [compactSidebarPage, setCompactSidebarPage] = useState<string | null>(null);
  const [tourExpanded, setTourExpanded] = useState(false);
  const compact = useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );
  const activePage =
    workspacePageOrder.find((id) => workspacePages[id].path === pathname) ?? "home";
  const current = pagePresentation[activePage];
  const title = t(activePage === "projects" ? "nav.projectsTitle" : current.labelKey);
  const hasSidebar =
    activePage === "projects" ||
    activePage === "servers" ||
    activePage === "plugins" ||
    activePage === "secrets";
  const compactSidebarOpen = compactSidebarPage === pathname || tourExpanded;
  const collapsed = compact ? !compactSidebarOpen : sidebarCollapsed && !tourExpanded;
  const nativeMac = isTauriDesktop() && navigator.platform.startsWith("Mac");
  useEffect(() => {
    if (!compact) setCompactSidebarPage(null);
  }, [compact]);

  function changeCollapsed(next: boolean) {
    if (compact) {
      setCompactSidebarPage(next ? null : pathname);
      return;
    }
    setSidebarCollapsed(next);
    try {
      window.localStorage.setItem(COLLAPSE_KEY, String(next));
    } catch {
      // 禁用站点存储时，桌面端仍会保存偏好。
    }
    void saveDesktopPreference(COLLAPSE_KEY, String(next));
  }

  const railItems: IqujiDesktopRailItem[] = workspacePageOrder.map((id) => ({
    id,
    active: id === activePage,
    icon: <IqujiIcon decorative name={pagePresentation[id].icon} />,
    label: t(pagePresentation[id].labelKey),
    badge: id === "home" ? undefined : <OperationActivityDot scope={{ navigation: id }} />,
    onSelect: () => {
      setCompactSidebarPage(null);
      void navigate({ to: workspacePages[id].path });
    },
  }));

  const sidebar = <div className="ops-workspace-sidebar" ref={setSidebarHost} />;
  return (
    <SidebarHost.Provider value={sidebarHost}>
      <IqujiDesktopWorkbench
        contentId="ops-main-content"
        skipLinkLabel={t("nav.skipToContent")}
        railItems={railItems.filter(
          (item) => !["settings", "application-templates"].includes(item.id),
        )}
        railFooter={
          <IqujiDesktopRail
            label={t("nav.settings")}
            items={railItems.filter((item) =>
              ["settings", "application-templates"].includes(item.id),
            )}
            className="ops-rail-footer"
          />
        }
        railLabel={t("nav.main")}
        windowControlsSpace={nativeMac ? 82 : 0}
        dragRegion={nativeMac}
        titleBarAttributes={nativeMac ? { "data-tauri-drag-region": "deep" } : undefined}
        historyNavigation={{
          backLabel: t("shell.back"),
          forwardLabel: t("shell.forward"),
          onBack: () => window.history.back(),
          onForward: () => window.history.forward(),
        }}
        left={hasSidebar && !compact ? sidebar : undefined}
        leftAvailable={hasSidebar}
        leftCollapsed={collapsed}
        onLeftCollapsedChange={changeCollapsed}
        defaultLeftWidth={activePage === "projects" ? 260 : 280}
        leftMinWidth={activePage === "projects" ? 220 : 240}
        leftMaxWidth={activePage === "projects" ? 360 : 380}
        leftResizeLabel={t("projects.resizeLabel")}
        sidebarToggleLabel={t(collapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}
        centerTitle={title}
        centerIcon={<IqujiIcon decorative name={current.icon} />}
        centerMinWidth={0}
        globalActions={
          <>
            <TutorialMenu path={pathname} expand={setTourExpanded} />
            <span className="ops-control-plane-status">
              <StatusBadge
                tone={healthy ? "positive" : health.isPending ? "neutral" : "critical"}
              />
              {t(
                healthy
                  ? "shell.controlPlaneHealthy"
                  : health.isPending
                    ? "shell.controlPlaneChecking"
                    : "shell.controlPlaneUnavailable",
              )}
            </span>
          </>
        }
        center={
          <div className="ops-shell-main">
            <Outlet />
          </div>
        }
      />
      {compact && hasSidebar ? (
        <IqujiDrawer
          open={compactSidebarOpen}
          onOpenChange={(open) => changeCollapsed(!open)}
          title={title}
          closeLabel={t("common.close")}
          width="min(340px, 90vw)"
          bodyClassName="ops-workspace-sidebar"
        >
          {sidebar}
        </IqujiDrawer>
      ) : null}
      <TutorialOverlay />
      <ActionGuideOverlay />
      <AutomationWindow />
      <OperationLogHost />
    </SidebarHost.Provider>
  );
}

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "true";
  } catch {
    return false;
  }
}
