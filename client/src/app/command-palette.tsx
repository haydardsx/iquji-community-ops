import { IqujiButton } from "@iquji-community/web-component";
import {
  IqujiSearchDialog,
  type IqujiSearchDialogGroup,
} from "@iquji-community/web-component/patterns";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { workspacePageOrder, workspacePages } from "@/contracts/pages";
import { fetchProjects } from "@/features/projects/api";
import { fetchServerAssets } from "@/features/servers/api";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import {
  buildCommandGroups,
  type CommandDestination,
  type CommandEntry,
  type CommandPage,
} from "./command-items";
import { currentCommandShortcutLabel } from "./command-shortcut";
import { pagePresentation } from "./page-presentation";

/** 顶栏居中命令胶囊：只负责打开面板，窄屏由样式收成图标。 */
export function CommandTrigger({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <IqujiButton
      aria-label={`${label} · ${currentCommandShortcutLabel()}`}
      aria-keyshortcuts="Meta+K Control+K"
      className="ops-command-trigger"
      compact
      data-ops-guide-control="shell.command.open"
      iconStart={<IqujiIcon decorative name="search" size={15} />}
      onClick={onOpen}
      variant="secondary"
    >
      <span className="ops-command-trigger__label">{label}</span>
      <kbd className="ops-command-kbd">{currentCommandShortcutLabel()}</kbd>
    </IqujiButton>
  );
}

/** 命令面板：复用 Community 搜索对话框的过滤与键盘行为，只做只读导航。 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    enabled: open,
    staleTime: 30_000,
  });
  const servers = useQuery({
    queryKey: ["servers", "assets"],
    queryFn: fetchServerAssets,
    enabled: open,
    staleTime: 30_000,
  });
  const pages = useMemo<CommandPage[]>(
    () =>
      workspacePageOrder.map((id) => ({
        id,
        title: t(id === "projects" ? "nav.projectsTitle" : pagePresentation[id].labelKey),
        icon: pagePresentation[id].icon,
        path: workspacePages[id].path,
      })),
    [t],
  );
  const groups = useMemo(
    () =>
      buildCommandGroups({
        pages,
        projects: projects.data?.items ?? [],
        servers: servers.data?.items ?? [],
        labels: {
          pages: t("command.groupPages"),
          projects: t("command.groupProjects"),
          servers: t("command.groupServers"),
        },
      }),
    [pages, projects.data?.items, servers.data?.items, t],
  );
  const entries = useMemo(
    () => new Map(groups.flatMap((group) => group.items.map((item) => [item.id, item]))),
    [groups],
  );
  const dialogGroups = useMemo<IqujiSearchDialogGroup[]>(
    () =>
      groups.map((group) => ({
        id: group.id,
        label: group.label,
        items: group.items.map((item) => ({
          id: item.id,
          title: item.title,
          description: item.description,
          icon: <IqujiIcon decorative name={item.icon} size={16} />,
          keywords: item.keywords,
          metadata: item.metadata ? <span className="ops-mono">{item.metadata}</span> : undefined,
        })),
      })),
    [groups],
  );

  function go(entry: CommandEntry) {
    const destination: CommandDestination = entry.destination;
    onOpenChange(false);
    if (destination.kind === "page") {
      void navigate({ to: workspacePages[destination.id].path });
      return;
    }
    if (destination.kind === "project") {
      void navigate({
        to: workspacePages.projects.path,
        search: (current) => ({
          ...current,
          projectId: destination.id,
          applicationId: undefined,
          projectTab: "applications" as const,
        }),
      });
      return;
    }
    void navigate({
      to: workspacePages.servers.path,
      search: (current) => ({ ...current, serverId: destination.id, tab: undefined }),
    });
  }

  return (
    <IqujiSearchDialog
      closeLabel={t("common.close")}
      emptyLabel={t("command.empty")}
      groups={dialogGroups}
      onOpenChange={onOpenChange}
      onSelect={(id) => {
        const entry = entries.get(id);
        if (entry) go(entry);
      }}
      open={open}
      placeholder={t("command.placeholder")}
      title={t("command.title")}
    />
  );
}
