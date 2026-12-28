import {
  IqujiBadge,
  IqujiDropdownMenu,
  IqujiIconButton,
  IqujiSkeleton,
  IqujiTree,
} from "@iquji-community/web-component";
import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import type { Application, Project } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { noteGuideFormOpen } from "@/shared/tutorial/action-guide-state";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { fetchProjectApplications } from "./api";

type ProjectNode = {
  id: string;
  label: string;
} & (
  | {
      kind: "project";
      project: Project;
      children: ProjectNode[];
      count: number;
      loading: boolean;
      failed: boolean;
    }
  | { kind: "application"; application: Application }
);

export function ProjectTree({
  projects,
  selectedProjectId,
  selectedApplicationId,
  onSelectApplication,
  onCreateApplication,
  onEditProject,
  onDeleteProject,
}: {
  projects: Project[];
  selectedProjectId?: string;
  selectedApplicationId?: string;
  onSelectApplication: (projectId: string, applicationId: string) => void;
  onCreateApplication: (projectId: string) => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(() => new Set<string>());
  const queries = useQueries({
    queries: projects.map((project) => ({
      queryKey: ["project-applications", project.id],
      queryFn: () => fetchProjectApplications(project.id),
      enabled: !collapsed.has(project.id),
      refetchInterval: 5000,
    })),
  });
  const items: ProjectNode[] = projects.map((project, index) => {
    const query = queries[index];
    const apps = query.data?.items ?? [];
    return {
      kind: "project",
      id: project.id,
      label: project.name,
      project,
      count: query.data?.items.length ?? project.applicationIds?.length ?? 0,
      loading: query.isLoading,
      failed: query.isError,
      children: apps.map((application) => ({
        kind: "application",
        id: `app:${application.id}`,
        label: application.name,
        application,
      })),
    };
  });
  const nodes = new Map<string, ProjectNode>();
  for (const item of items) {
    nodes.set(item.id, item);
    if (item.kind === "project") {
      for (const child of item.children) nodes.set(child.id, child);
    }
  }
  // 项目只是分组标题，具体应用才是可进入的工作区目标。
  const selected = selectedApplicationId ? `app:${selectedApplicationId}` : undefined;

  return (
    <IqujiTree<ProjectNode>
      label={t("nav.projectsTitle")}
      items={items}
      getId={(node) => node.id}
      getLabel={(node) => node.label}
      getChildren={(node) => (node.kind === "project" ? node.children : undefined)}
      selectedIds={selected ? [selected] : []}
      expandedIds={projects.filter((p) => !collapsed.has(p.id)).map((p) => p.id)}
      onExpandedIdsChange={(ids) => {
        // 只更新当前列表中的项目，保留暂时被搜索过滤的分支状态。
        const expanded = new Set(ids);
        setCollapsed((previous) => {
          const next = new Set(previous);
          for (const { id } of projects) {
            if (expanded.has(id)) next.delete(id);
            else next.add(id);
          }
          return next;
        });
      }}
      onSelectedIdsChange={([id]) => {
        const node = nodes.get(id);
        // 点击、回车和空格共用选择回调，方向键与箭头的展开事件由树组件处理。
        if (node?.kind === "application") {
          onSelectApplication(node.application.projectId, node.application.id);
        } else if (node?.children.length) {
          setCollapsed((previous) => {
            const next = new Set(previous);
            if (!next.delete(id)) next.add(id);
            return next;
          });
        }
      }}
      renderIcon={(node) => (
        <IqujiIcon decorative name={node.kind === "project" ? "folder" : "boxes"} size={15} />
      )}
      renderActions={(node) => (
        <>
          {node.kind === "application" ? (
            <OperationActivityDot
              scope={{ assetApplicationId: node.application.id, navigation: "projects" }}
              interactive
            />
          ) : (
            <>
              {node.loading ? (
                <IqujiSkeleton width={16} height={12} />
              ) : node.failed ? (
                <IqujiBadge
                  variant="dot"
                  tone="danger"
                  aria-label={t("projects.appsLoadFailed")}
                  title={t("projects.appsLoadFailed")}
                />
              ) : (
                <span className="ops-project-count">{node.count}</span>
              )}
              <OperationActivityDot
                scope={{ projectId: node.id, navigation: "projects" }}
                interactive
              />
              <IqujiIconButton
                compact
                variant="ghost"
                label={t("projects.addApp")}
                data-ops-guide-open={
                  node.id === selectedProjectId ? "application.create" : undefined
                }
                icon={<IqujiIcon decorative name="plus" size={14} />}
                onClick={() => onCreateApplication(node.id)}
              />
              {!node.project.builtin && (
                <IqujiDropdownMenu
                  ariaLabel={t("common.actions")}
                  trigger={
                    <IqujiIconButton
                      compact
                      variant="ghost"
                      data-ops-guide-menu={
                        node.id === selectedProjectId ? "project.edit" : undefined
                      }
                      label={t("common.actions")}
                      icon={<IqujiIcon decorative name="more" size={14} />}
                    />
                  }
                  items={[
                    {
                      key: "edit",
                      label: t("projects.editProject"),
                      onSelect: () => {
                        if (node.id === selectedProjectId) noteGuideFormOpen("project.edit");
                        onEditProject(node.project);
                      },
                    },
                    {
                      key: "delete",
                      label: t("projects.deleteConfirmLabel"),
                      tone: "danger",
                      onSelect: () => onDeleteProject(node.project),
                    },
                  ]}
                />
              )}
            </>
          )}
        </>
      )}
    />
  );
}
