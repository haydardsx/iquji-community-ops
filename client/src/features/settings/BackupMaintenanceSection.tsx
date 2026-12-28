import { IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import {
  IqujiSettingsActionRow,
  IqujiSettingsContent,
  IqujiSettingsSection,
} from "@iquji-community/web-component/patterns";
import { useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import type { DataMaintenanceAction } from "./api";
import { BackupExportDrawer } from "./BackupExportDrawer";
import { BackupRestoreDrawer } from "./BackupRestoreDrawer";
import { DataMaintenanceDialog } from "./DataMaintenanceDialog";
import { SettingsPageTitle } from "./SettingsPageTitle";
import "./backup-settings.css";

function BackupActionCard({
  icon,
  meta,
  title,
  hint,
  onOpen,
}: {
  icon: "download" | "upload";
  meta: string;
  title: string;
  hint: string;
  onOpen: () => void;
}) {
  return (
    <article className="ops-backup-settings__card">
      <div className="ops-backup-settings__head">
        <span className="ops-backup-settings__icon">
          <OpsIcon decorative name={icon} size={17} strokeWidth={1.7} />
        </span>
        <span className="ops-backup-settings__meta">{meta}</span>
      </div>
      <h3>{title}</h3>
      <div className="ops-backup-settings__foot">
        <span>{hint}</span>
        <IqujiIconButton
          aria-haspopup="dialog"
          className="ops-backup-settings__open"
          icon={<OpsIcon decorative name={icon} size={15} strokeWidth={1.75} />}
          label={title}
          onClick={onOpen}
          variant="secondary"
        />
      </div>
    </article>
  );
}

/** 备份与数据维护保留四个操作入口，各自打开分步对话框。 */
export function BackupMaintenanceSection() {
  const { t } = useI18n();
  const [exportOpen, setExportOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [maintenanceAction, setMaintenanceAction] = useState<DataMaintenanceAction | null>(null);

  return (
    <IqujiSettingsContent
      className="ops-settings-reference ops-backup-settings"
      description={t("settings.backupMaintenanceDesc")}
      title={
        <SettingsPageTitle
          root={t("settings.breadcrumbRoot")}
          group={t("settings.breadcrumbSystem")}
          page={t("settings.breadcrumbBackup")}
          title={t("settings.backupMaintenance")}
        />
      }
    >
      <IqujiSettingsSection
        className="ops-backup-settings__archives"
        title={t("backup.sectionTitle")}
      >
        <div className="ops-backup-settings__grid">
          <BackupActionCard
            icon="download"
            meta=".iquops-backup"
            title={t("backup.exportRowLabel")}
            hint={t("backup.exportRowDesc")}
            onOpen={() => setExportOpen(true)}
          />
          <BackupActionCard
            icon="upload"
            meta={t("backup.restoreMeta")}
            title={t("backup.restoreRowLabel")}
            hint={t("backup.restoreRowDesc")}
            onOpen={() => setRestoreOpen(true)}
          />
        </div>
      </IqujiSettingsSection>

      <IqujiSettingsSection title={t("maintenance.sectionTitle")}>
        <IqujiSettingsActionRow
          action={
            <IqujiButton
              aria-description={t("maintenance.clearLogsRowDesc")}
              aria-haspopup="dialog"
              className="ops-backup-settings__action"
              compact
              onClick={() => setMaintenanceAction("clear_logs")}
              variant="secondary"
            >
              {t("maintenance.openClearLogsDialog")}
            </IqujiButton>
          }
          label={
            <span className="ops-backup-settings__label">
              <span className="ops-backup-settings__icon">
                <OpsIcon decorative name="trash" size={15} strokeWidth={1.7} />
              </span>
              {t("maintenance.clearLogsRowLabel")}
            </span>
          }
        />
        <IqujiSettingsActionRow
          action={
            <IqujiButton
              aria-description={t("maintenance.factoryResetRowDesc")}
              aria-haspopup="dialog"
              className="ops-backup-settings__action"
              compact
              onClick={() => setMaintenanceAction("factory_reset")}
              variant="danger"
            >
              {t("maintenance.openFactoryResetDialog")}
            </IqujiButton>
          }
          label={
            <span className="ops-backup-settings__label">
              <span className="ops-backup-settings__icon" data-danger="true">
                <OpsIcon decorative name="rotate-ccw" size={15} strokeWidth={1.7} />
              </span>
              {t("maintenance.factoryResetRowLabel")}
            </span>
          }
        />
      </IqujiSettingsSection>

      <BackupExportDrawer onClose={() => setExportOpen(false)} open={exportOpen} />
      <BackupRestoreDrawer onClose={() => setRestoreOpen(false)} open={restoreOpen} />
      <DataMaintenanceDialog
        action={maintenanceAction}
        onClose={() => setMaintenanceAction(null)}
      />
    </IqujiSettingsContent>
  );
}
