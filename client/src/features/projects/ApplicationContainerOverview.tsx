import { IqujiButton, IqujiTag } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { useMemo, useState } from "react";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { FieldHelp } from "@/shared/ui/field-help";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { PropertyRow } from "@/shared/ui/property-row";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import {
  ContainerCommandDialog,
  type ContainerCommandName,
  ContainerPortsDialog,
  ContainerVolumesDialog,
} from "./ContainerEditDialogs";
import { type ApplicationForm, formValues } from "./model";

type NamedPortRow = {
  name: string;
  protocol: "http" | "tcp" | "udp";
  targetPort: number;
};

type VolumeRow = {
  name: string;
  target: string;
};

const COMMAND_KEYS: ContainerCommandName[] = [
  "command",
  "healthCommand",
  "logCommand",
  "initializeCommand",
];

/** 端口、持久卷和命令各自编辑，留空的健康命令沿用服务检查。 */
export function ApplicationContainerOverview({
  config,
  disabled,
  saving,
  onSave,
}: {
  config: ApplicationDeploymentConfig;
  disabled: boolean;
  saving: boolean;
  onSave: (patch: Partial<ApplicationForm>) => Promise<void>;
}) {
  const { t } = useI18n();
  const [portsOpen, setPortsOpen] = useState(false);
  const [volumesOpen, setVolumesOpen] = useState(false);
  const [editingCommand, setEditingCommand] = useState<ContainerCommandName | null>(null);

  const values = useMemo(() => formValues(config), [config]);
  const ports = values.ports;
  const volumes = values.volumes;

  const portColumns: IqujiDataTableColumn<NamedPortRow>[] = useMemo(
    () => [
      {
        id: "name",
        header: t("common.name"),
        cell: ({ row }) => row.original.name || t("projects.unnamedPort"),
      },
      {
        id: "protocol",
        header: t("projects.protocol"),
        cell: ({ row }) => (
          <IqujiTag size="sm" tone={row.original.protocol === "http" ? "info" : "neutral"}>
            {row.original.protocol.toUpperCase()}
          </IqujiTag>
        ),
      },
      {
        id: "targetPort",
        header: t("projects.containerPort"),
        cell: ({ row }) => <code className="ops-overview-code">{row.original.targetPort}</code>,
      },
    ],
    [t],
  );

  const volumeColumns: IqujiDataTableColumn<VolumeRow>[] = useMemo(
    () => [
      {
        id: "name",
        header: t("projects.volumeName"),
        cell: ({ row }) => (
          <RecordSnippet inline value={row.original.name} label={t("projects.volumeName")} />
        ),
      },
      {
        id: "target",
        header: t("projects.mountTarget"),
        cell: ({ row }) => (
          <RecordSnippet inline value={row.original.target} label={t("projects.mountTarget")} />
        ),
      },
    ],
    [t],
  );

  return (
    <div className="ops-workspace-stack">
      <section className="iquji-settings-section" aria-label={t("projects.ports")}>
        <header className="iquji-settings-section__header">
          <div>
            <h2 className="ops-label-with-help">
              <span>{t("projects.ports")}</span>
              <FieldHelp label={t("projects.ports")} help={t("projects.portsDesc")} />
            </h2>
          </div>
          <div className="iquji-settings-section__actions">
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="pencil" size={14} />}
              disabled={disabled}
              onClick={() => setPortsOpen(true)}
            >
              {t("projects.managePorts")}
            </IqujiButton>
          </div>
        </header>
        {ports.length ? (
          <IqujiDataTable
            label={t("projects.ports")}
            data={ports}
            rowKey={(row) => `${row.name}:${row.protocol}:${row.targetPort}`}
            columns={portColumns}
          />
        ) : (
          <div className="iquji-settings-section__rows ops-overview-rows">
            <PropertyRow
              icon="network"
              label={t("projects.ports")}
              mono
              value={<span className="ops-muted">{t("projects.emptyPorts")}</span>}
            />
          </div>
        )}
      </section>

      <section className="iquji-settings-section" aria-label={t("projects.volumes")}>
        <header className="iquji-settings-section__header">
          <div>
            <h2 className="ops-label-with-help">
              <span>{t("projects.volumes")}</span>
              <FieldHelp label={t("projects.volumes")} help={t("projects.volumesDesc")} />
            </h2>
          </div>
          <div className="iquji-settings-section__actions">
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="pencil" size={14} />}
              disabled={disabled}
              onClick={() => setVolumesOpen(true)}
            >
              {t("projects.manageVolumes")}
            </IqujiButton>
          </div>
        </header>
        {volumes.length ? (
          <IqujiDataTable
            label={t("projects.volumes")}
            data={volumes}
            rowKey={(row) => `${row.name}:${row.target}`}
            columns={volumeColumns}
          />
        ) : (
          <div className="iquji-settings-section__rows ops-overview-rows">
            <PropertyRow
              icon="hard-drive"
              label={t("projects.volumes")}
              value={<span className="ops-muted">{t("projects.emptyVolumes")}</span>}
            />
          </div>
        )}
      </section>

      <section className="iquji-settings-section" aria-label={t("projects.containerCommandsTitle")}>
        <header className="iquji-settings-section__header">
          <div>
            <h2 className="ops-label-with-help">
              <span>{t("projects.containerCommandsTitle")}</span>
              <FieldHelp
                label={t("projects.containerCommandsTitle")}
                help={t("projects.containerCommandsDesc")}
              />
            </h2>
          </div>
        </header>
        <div className="iquji-settings-section__rows ops-overview-rows">
          {COMMAND_KEYS.map((cmdName) => {
            const draft = values[cmdName];
            const configured = Boolean(draft.text.trim());
            return (
              <div className="iquji-settings-row" key={cmdName}>
                <div className="iquji-settings-row__copy">
                  <span className="iquji-settings-row__label">{t(`projects.${cmdName}`)}</span>
                  <span className="iquji-settings-row__description">
                    {configured ? (
                      <code className="ops-overview-code ops-overview-code--truncate">
                        {draft.text}
                      </code>
                    ) : cmdName === "healthCommand" && config.readiness ? (
                      t("projects.healthInherited", {
                        path: config.readiness.path,
                        codes: config.readiness.statusCodes.join(", "),
                      })
                    ) : (
                      t(`projects.${cmdName}Desc`)
                    )}
                  </span>
                </div>
                <div className="iquji-settings-row__control">
                  <IqujiButton
                    compact
                    variant="secondary"
                    iconStart={
                      <IqujiIcon decorative name={configured ? "pencil" : "plus"} size={14} />
                    }
                    data-ops-guide-action={
                      cmdName === "logCommand" && !disabled
                        ? "application_log_configure"
                        : undefined
                    }
                    disabled={disabled}
                    onClick={() => setEditingCommand(cmdName)}
                  >
                    {configured ? t("common.edit") : t("common.add")}
                  </IqujiButton>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ContainerPortsDialog
        open={portsOpen}
        config={config}
        saving={saving}
        onOpenChange={setPortsOpen}
        onSave={onSave}
      />
      <ContainerVolumesDialog
        open={volumesOpen}
        config={config}
        saving={saving}
        onOpenChange={setVolumesOpen}
        onSave={onSave}
      />
      <ContainerCommandDialog
        commandName={editingCommand}
        config={config}
        saving={saving}
        onClose={() => setEditingCommand(null)}
        onSave={onSave}
      />
    </div>
  );
}
