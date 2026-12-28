import {
  IqujiBadge,
  IqujiDrawer,
  IqujiIconButton,
  IqujiNavigationRail,
  type IqujiNavigationRailItem,
} from "@iquji-community/web-component";
import { IqujiWindowTitleBar } from "@iquji-community/web-component/window";
import { IqujiWorkbench, type IqujiWorkbenchState } from "@iquji-community/web-component/workbench";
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
import { workspacePageOrder, workspacePages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { isTauriDesktop } from "@/shared/desktop/external-url";
import { saveDesktopPreference } from "@/shared/desktop/preferences";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { ActionGuideOverlay } from "@/shared/tutorial/ActionGuideOverlay";
import { TutorialMenu, TutorialOverlay } from "@/shared/tutorial/Tutorial";
import { OperationLogHost } from "@/shared/ui/operation-log-drawer";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { AutomationWindow } from "./AutomationWindow";
import { CommandPalette, CommandTrigger } from "./command-palette";
import { isCommandShortcut } from "./command-shortcut";
import { pagePresentation } from "./page-presentation";
import { shellControls } from "./shell-controls";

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
  const [navigationWidth, setNavigationWidth] = useState<number>();
  const [focusedPage, setFocusedPage] = useState<string | null>(null);
  const [compactSidebarPage, setCompactSidebarPage] = useState<string | null>(null);
  const [tourExpanded, setTourExpanded] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  useAutomationScope(
    "shell",
    "",
    pathname,
    undefined,
    shellControls(commandOpen, () => setCommandOpen(true)),
  );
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
  const focused = hasSidebar && !compact && !tourExpanded && focusedPage === pathname;
  const collapsed = compact ? !compactSidebarOpen : (sidebarCollapsed || focused) && !tourExpanded;
  const nativeMac = isTauriDesktop() && navigator.platform.startsWith("Mac");
  useEffect(() => {
    if (!compact) setCompactSidebarPage(null);
  }, [compact]);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isCommandShortcut(event)) return;
      event.preventDefault();
      setCommandOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function changeLayout(next: IqujiWorkbenchState) {
    setNavigationWidth(next.navigationWidth);
    setFocusedPage(next.view === "focus-primary" ? pathname : null);
    if (tourExpanded || next.navigationCollapsed === sidebarCollapsed) return;
    const nextCollapsed = next.navigationCollapsed;
    setSidebarCollapsed(nextCollapsed);
    try {
      window.localStorage.setItem(COLLAPSE_KEY, String(nextCollapsed));
    } catch {
      // 禁用站点存储时，桌面端仍会保存偏好。
    }
    void saveDesktopPreference(COLLAPSE_KEY, String(nextCollapsed));
  }

  const railItems: IqujiNavigationRailItem[] = workspacePageOrder.map((id) => ({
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
  const history = (
    <>
      <IqujiIconButton
        compact
        variant="ghost"
        label={t("shell.back")}
        icon={<IqujiIcon decorative name="chevron-left" />}
        onClick={() => window.history.back()}
      />
      <IqujiIconButton
        compact
        variant="ghost"
        label={t("shell.forward")}
        icon={<IqujiIcon decorative name="chevron-right" />}
        onClick={() => window.history.forward()}
      />
    </>
  );
  const actions = (
    <>
      <TutorialMenu path={pathname} expand={setTourExpanded} />
      <span className="ops-control-plane-status" role="status">
        <IqujiBadge
          variant="dot"
          aria-hidden="true"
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
  const sidebarLabel = t(collapsed ? "shell.expandSidebar" : "shell.collapseSidebar");
  const layout: IqujiWorkbenchState = {
    view: focused ? "focus-primary" : "primary",
    navigationCollapsed: sidebarCollapsed && !tourExpanded,
    navigationWidth: navigationWidth ?? 280,
    secondaryWidth: 420,
  };
  const sidebarToggle =
    (nativeMac || compact) && hasSidebar ? (
      <IqujiIconButton
        compact
        label={sidebarLabel}
        variant="ghost"
        aria-expanded={!collapsed}
        icon={<IqujiIcon decorative name="panel-left" />}
        onClick={() => {
          if (compact) setCompactSidebarPage(compactSidebarOpen ? null : pathname);
          else changeLayout({ ...layout, view: "primary", navigationCollapsed: !collapsed });
        }}
      />
    ) : null;
  return (
    <SidebarHost.Provider value={sidebarHost}>
      <IqujiWorkbench
        heightMode="viewport"
        labels={{
          skipToContent: t("nav.skipToContent"),
          navigation: sidebarLabel,
          primary: title,
          resizeNavigation: t("shell.resizeSidebar"),
          focusPrimary: t("shell.focusPrimary"),
          restore: t("shell.restore"),
        }}
        rail={
          <IqujiNavigationRail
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
                className="ops-rail-footer"
                showDivider={false}
              />
            }
          />
        }
        titleBar={
          nativeMac ? (
            <IqujiWindowTitleBar
              data-tauri-drag-region="deep"
              dragRegion
              leading={
                <>
                  <span className="ops-titlebar-brand">iQuji Ops</span>
                  <span className="ops-titlebar-history">
                    {sidebarToggle}
                    {history}
                  </span>
                </>
              }
              actions={
                <>
                  {actions}
                  {hasSidebar && !compact && (focused || !collapsed) ? (
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      label={t(focused ? "shell.restore" : "shell.focusPrimary")}
                      icon={<IqujiIcon decorative name={focused ? "minimize" : "maximize"} />}
                      onClick={() => setFocusedPage(focused ? null : pathname)}
                    />
                  ) : null}
                </>
              }
            >
              <CommandTrigger label={t("command.open")} onOpen={() => setCommandOpen(true)} />
            </IqujiWindowTitleBar>
          ) : undefined
        }
        toolbar={
          nativeMac ? undefined : (
            <div className="ops-topbar">
              <div className="ops-topbar__leading">
                {sidebarToggle}
                {!nativeMac ? history : null}
                <span className="ops-workspace-title">
                  <IqujiIcon decorative name={current.icon} />
                  <span>{title}</span>
                </span>
              </div>
              <div className="ops-topbar__center">
                <CommandTrigger label={t("command.open")} onOpen={() => setCommandOpen(true)} />
              </div>
              <div className="ops-topbar__trailing">{!nativeMac ? actions : null}</div>
            </div>
          )
        }
        navigation={hasSidebar && !compact ? sidebar : undefined}
        sizing={{
          navigationMinWidth: 240,
          navigationMaxWidth: 380,
          primaryMinWidth: 420,
        }}
        value={layout}
        onChange={changeLayout}
        primary={
          <main className="ops-shell-main" id="ops-main-content">
            <Outlet />
          </main>
        }
      />
      {compact && hasSidebar ? (
        <IqujiDrawer
          open={compactSidebarOpen}
          onOpenChange={(open) => setCompactSidebarPage(open ? pathname : null)}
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
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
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
