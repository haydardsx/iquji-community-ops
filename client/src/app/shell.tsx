import {
  IqujiBadge,
  IqujiDrawer,
  IqujiIconButton,
  IqujiNavigationRail,
  type IqujiNavigationRailItem,
} from "@iquji-community/web-component";
import { IqujiWindowTitleBar } from "@iquji-community/web-component/window";
import { IqujiWorkbench, type IqujiWorkbenchState } from "@iquji-community/web-component/workbench";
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
  "application-templates": { labelKey: "templates.title", icon: "layout-dashboard" },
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
  const [widths, setWidths] = useState<Partial<Record<PageID, number>>>({});
  const [focusedPage, setFocusedPage] = useState<PageID | null>(null);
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

  const railItems: IqujiNavigationRailItem[] = workspacePageOrder.map((id) => ({
    id,
    active: id === activePage,
    icon: <IqujiIcon decorative name={pagePresentation[id].icon} />,
    label: t(pagePresentation[id].labelKey),
    badge: id === "home" ? undefined : <OperationActivityDot scope={{ navigation: id }} />,
    onSelect: () => {
      setCompactSidebarPage(null);
      setFocusedPage(null);
      void navigate({ to: workspacePages[id].path });
    },
  }));

  const sidebar = <div className="ops-workspace-sidebar" ref={setSidebarHost} />;
  const docked = hasSidebar && !compact;
  const projects = activePage === "projects";
  const focused = docked && focusedPage === activePage && !tourExpanded;
  function changeLayout(next: IqujiWorkbenchState) {
    setFocusedPage(next.view === "focus-primary" ? activePage : null);
    if (next.navigationCollapsed !== collapsed) changeCollapsed(next.navigationCollapsed);
    setWidths((current) => ({ ...current, [activePage]: next.navigationWidth }));
  }
  const historyControls = (
    <>
      {compact && hasSidebar && (
        <IqujiIconButton
          label={t(collapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}
          aria-expanded={!collapsed}
          compact
          variant="ghost"
          icon={<IqujiIcon decorative name="panel-left" />}
          onClick={() => changeCollapsed(!collapsed)}
        />
      )}
      <IqujiIconButton
        label={t("shell.back")}
        compact
        variant="ghost"
        icon={<IqujiIcon decorative name="arrow-left" />}
        onClick={() => window.history.back()}
      />
      <IqujiIconButton
        label={t("shell.forward")}
        compact
        variant="ghost"
        icon={<IqujiIcon decorative name="arrow-right" />}
        onClick={() => window.history.forward()}
      />
    </>
  );
  const heading = (
    <span className="ops-workspace-title">
      <IqujiIcon decorative name={current.icon} size={16} />
      <span>{title}</span>
    </span>
  );
  const actions = (
    <>
      <TutorialMenu path={pathname} expand={setTourExpanded} />
      <span role="status" className="ops-control-plane-status">
        <IqujiBadge
          aria-hidden="true"
          variant="dot"
          tone={healthy ? "success" : health.isPending ? "neutral" : "danger"}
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
  );
  const titleBar = (
    <IqujiWindowTitleBar
      className={docked ? "ops-inline-title-bar" : undefined}
      windowControlsSpace={nativeMac && !docked ? 82 : 0}
      dragRegion={nativeMac}
      data-tauri-drag-region={nativeMac ? "deep" : undefined}
      leading={historyControls}
      actions={actions}
    >
      {heading}
    </IqujiWindowTitleBar>
  );
  return (
    <SidebarHost.Provider value={sidebarHost}>
      <IqujiWorkbench
        heightMode="viewport"
        labels={{
          skipToContent: t("nav.skipToContent"),
          navigation: t(collapsed || focused ? "shell.expandSidebar" : "shell.collapseSidebar"),
          primary: title,
          resizeNavigation: t("projects.resizeLabel"),
          focusPrimary: t("shell.focusPrimary"),
          restore: t("shell.restoreLayout"),
        }}
        rail={
          <IqujiNavigationRail
            className={nativeMac && docked ? "ops-mac-rail" : undefined}
            label={t("nav.main")}
            items={railItems.filter(
              (item) => !["settings", "application-templates"].includes(item.id),
            )}
            footer={
              <IqujiNavigationRail
                label={t("nav.settings")}
                items={railItems.filter((item) =>
                  ["settings", "application-templates"].includes(item.id),
                )}
                showDivider={false}
                className="ops-rail-footer"
              />
            }
          />
        }
        titleBar={docked ? undefined : titleBar}
        toolbar={docked ? titleBar : undefined}
        navigation={docked ? sidebar : undefined}
        value={{
          view: focused ? "focus-primary" : "primary",
          navigationCollapsed: collapsed,
          navigationWidth: widths[activePage] ?? (projects ? 260 : 280),
          secondaryWidth: 420,
        }}
        onChange={changeLayout}
        sizing={{
          navigationMinWidth: projects ? 220 : 240,
          navigationMaxWidth: projects ? 360 : 380,
          primaryMinWidth: 420,
        }}
        primary={
          <main id="ops-main-content" className="ops-shell-main">
            <Outlet />
          </main>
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
