import type { PageID } from "@/contracts/pages";
import type { Project, Server } from "@/contracts/types";
import type { IqujiIconName } from "@/shared/ui/ops-icon";

export type CommandDestination =
  | { kind: "page"; id: PageID }
  | { kind: "project"; id: string }
  | { kind: "server"; id: string };

export type CommandEntry = {
  id: string;
  title: string;
  description?: string;
  icon: IqujiIconName;
  keywords: string;
  metadata?: string;
  destination: CommandDestination;
};

export type CommandGroup = {
  id: "pages" | "projects" | "servers";
  label: string;
  items: CommandEntry[];
};

export type CommandPage = {
  id: PageID;
  title: string;
  icon: IqujiIconName;
  path: string;
};

/** 命令面板条目：页面、项目和服务器的统一只读描述，供键盘面板过滤与跳转。 */
export function buildCommandGroups(input: {
  pages: readonly CommandPage[];
  projects: readonly Project[];
  servers: readonly Server[];
  labels: { pages: string; projects: string; servers: string };
}): CommandGroup[] {
  const groups: CommandGroup[] = [];

  if (input.pages.length) {
    groups.push({
      id: "pages",
      label: input.labels.pages,
      items: input.pages.map((page) => ({
        id: `page:${page.id}`,
        title: page.title,
        icon: page.icon,
        keywords: `${page.title} ${page.path}`,
        metadata: page.path,
        destination: { kind: "page", id: page.id },
      })),
    });
  }

  if (input.projects.length) {
    groups.push({
      id: "projects",
      label: input.labels.projects,
      items: input.projects.map((project) => ({
        id: `project:${project.id}`,
        title: project.name,
        description: project.description?.trim() || undefined,
        icon: "folder",
        keywords: [project.name, project.description, project.id].filter(Boolean).join(" "),
        destination: { kind: "project", id: project.id },
      })),
    });
  }

  if (input.servers.length) {
    groups.push({
      id: "servers",
      label: input.labels.servers,
      items: input.servers.map((server) => ({
        id: `server:${server.id}`,
        title: server.name,
        description: [server.publicHost, server.privateHost].filter(Boolean).join(" · "),
        icon: "server",
        keywords: [server.name, server.publicHost, server.privateHost, server.sshUser, server.id]
          .filter(Boolean)
          .join(" "),
        destination: { kind: "server", id: server.id },
      })),
    });
  }

  return groups;
}
