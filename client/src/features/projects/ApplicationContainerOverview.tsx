import { IqujiButton, IqujiDiagnosticBanner, IqujiTag } from "@iquji-community/web-component";
import {
  IqujiDataTable,
  type IqujiDataTableColumn,
} from "@iquji-community/web-component/data-table";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMemo, useState } from "react";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { FieldHelp } from "@/shared/ui/field-help";
import {
  ContainerCommandDialog,
  type ContainerCommandName,
  ContainerPortsDialog,
  ContainerReadinessDialog,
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

/** 容器设置只读概览页签：按分区直观展示就绪策略、端口、持久卷与命令，并在各自弹窗内保存。 */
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
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [portsOpen, setPortsOpen] = useState(false);
  const [volumesOpen, setVolumesOpen] = useState(false);
  const [editingCommand, setEditingCommand] = useState<ContainerCommandName | null>(null);

  const values = useMemo(() => formValues(config), [config]);
  const ports = values.ports;
  const volumes = values.volumes;
  const legacyPort = values.containerPort;
  const strategy = values.releaseStrategy;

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
        cell: ({ row }) => <span className="ops-overview-code">{row.original.name}</span>,
      },
      {
        id: "target",
        header: t("projects.mountTarget"),
        cell: ({ row }) => <code className="ops-overview-code">{row.original.target}</code>,
      },
    ],
    [t],
  );

  return (
    <div className="ops-workspace-stack">
      {disabled ? (
        <IqujiDiagnosticBanner
          compact
          tone="warning"
          title={t("projects.saveBeforeOtherTabEdit")}
        />
      ) : null}

      <section className="iquji-settings-section" aria-label={t("projects.releaseReadiness")}>
        <header className="iquji-settings-section__header">
          <div>
            <h2 className="ops-label-with-help">
              <span>{t("projects.releaseReadiness")}</span>
              <FieldHelp
                label={t("projects.releaseReadiness")}
                help={t("projects.releaseReadinessHint")}
              />
            </h2>
          </div>
          <div className="iquji-settings-section__actions">
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="pencil" size={14} />}
              disabled={disabled}
              onClick={() => setReadinessOpen(true)}
            >
              {t("common.edit")}
            </IqujiButton>
          </div>
        </header>
        <div className="iquji-settings-section__rows ops-overview-rows">
          <div className="iquji-settings-row">
            <div className="iquji-settings-row__copy">
              <span className="iquji-settings-row__label">{t("projects.releaseStrategy")}</span>
            </div>
            <div className="iquji-settings-row__control ops-overview-row__value">
              <IqujiTag size="sm" tone={strategy === "continuous" ? "info" : "neutral"}>
                {strategy === "continuous"
                  ? t("projects.continuousRelease")
                  : t("projects.maintenanceRelease")}
              </IqujiTag>
            </div>
          </div>
          {strategy === "continuous" ? (
            <>
              <div className="iquji-settings-row">
                <div className="iquji-settings-row__copy">
                  <span className="iquji-settings-row__label">{t("projects.readinessPath")}</span>
                </div>
                <div className="iquji-settings-row__control ops-overview-row__value">
                  <span className="ops-overview-inline-meta">
                    <code className="ops-overview-code">{values.readinessPath || "/"}</code>
                    <IqujiTag size="sm" tone="neutral">
                      {values.readinessCodes || "200"}
                    </IqujiTag>
                  </span>
                </div>
              </div>
              <div className="iquji-settings-row">
                <div className="iquji-settings-row__copy">
                  <span className="iquji-settings-row__label">
                    {t("projects.coexistenceConfirmed")}
                  </span>
                </div>
                <div className="iquji-settings-row__control ops-overview-row__value">
                  <IqujiTag size="sm" tone={values.coexistenceConfirmed ? "success" : "warning"}>
                    {t(
                      values.coexistenceConfirmed
                        ? "projects.readinessCoexistenceYes"
                        : "projects.readinessCoexistenceNo",
                    )}
                  </IqujiTag>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </section>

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
            <div className="iquji-settings-row">
              <div className="iquji-settings-row__copy">
                <span className="iquji-settings-row__label">
                  {legacyPort ? t("projects.containerPort") : t("projects.ports")}
                </span>
              </div>
              <div className="iquji-settings-row__control ops-overview-row__value">
                {legacyPort ? (
                  <code className="ops-overview-code">{legacyPort}</code>
                ) : (
                  <span className="ops-muted">{t("projects.emptyPorts")}</span>
                )}
              </div>
            </div>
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
            <div className="iquji-settings-row">
              <div className="iquji-settings-row__copy">
                <span className="iquji-settings-row__label">{t("projects.volumes")}</span>
              </div>
              <div className="iquji-settings-row__control ops-overview-row__value">
                <span className="ops-muted">{t("projects.emptyVolumes")}</span>
              </div>
            </div>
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

      <ContainerReadinessDialog
        open={readinessOpen}
        config={config}
        saving={saving}
        onOpenChange={setReadinessOpen}
        onSave={onSave}
      />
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
