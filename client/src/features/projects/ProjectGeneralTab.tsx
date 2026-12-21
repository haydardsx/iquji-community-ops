import { IqujiInput } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import type { Application, ProjectWorkspace } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { AssetOverviewTableSlot } from "./AssetOverviewSection";

export function ProjectGeneralTab({
  workspace,
  onSelectApplication,
  search,
  onSearchChange,
}: {
  workspace: ProjectWorkspace;
  onSelectApplication: (id: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const applications = workspace.applications;
  const filtered = applications.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const columns: IqujiDataTableColumn<Application>[] = [
    {
      accessorKey: "name",
      header: t("apps.title"),
      cell: ({ row }) => <strong>{row.original.name}</strong>,
    },
    {
      accessorKey: "description",
      header: t("common.description"),
      cell: ({ row }) => row.original.description || "—",
    },
    {
      id: "deployments",
      header: t("deployments.title"),
      cell: ({ row }) => row.original.deployments?.length ?? 0,
    },
  ];

  return (
    <div className="ops-project-list">
      {applications.length > 0 ? (
        <div className="ops-asset-toolbar">
          <div className="ops-project-search">
            <IqujiInput
              aria-label={t("projects.findApp")}
              placeholder={t("projects.findApp")}
              value={search}
              onChange={(event) => onSearchChange(event.currentTarget.value)}
            />
          </div>
          <span className="ops-muted ops-text-caption">{filtered.length}</span>
        </div>
      ) : null}
      <AssetOverviewTableSlot
        loadingLabel={t("common.loading")}
        empty={applications.length === 0 || filtered.length === 0}
        emptyTitle={applications.length === 0 ? t("projects.noApps") : t("projects.noMatchingApps")}
        emptyBody={
          applications.length === 0 ? t("projects.createFromTree") : t("projects.emptySearchBody")
        }
      >
        <IqujiDataTable
          label={t("apps.title")}
          data={filtered}
          columns={columns}
          onRowClick={(item) => onSelectApplication(item.id)}
          rowKey={(item) => item.id}
        />
      </AssetOverviewTableSlot>
    </div>
  );
}
