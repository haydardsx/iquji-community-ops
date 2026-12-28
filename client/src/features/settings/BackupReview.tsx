import { useI18n } from "@/shared/i18n";
import { type IqujiIconName, OpsIcon } from "@/shared/ui/ops-icon";
import type { BackupPreview, BackupScope, RestoreUpload } from "./api";
import { formatArchiveTimestamp, formatScopeLabel } from "./backup-maintenance-format";
import { BackupDependencyList, BackupDiagnosticBanners } from "./backup-maintenance-ui";
import { MaintenanceCounts } from "./MaintenanceCounts";
import "./backup-review.css";

const scopeIcons: Record<BackupScope, IqujiIconName> = {
  projects: "folder",
  servers: "server",
  domains_certificates: "globe",
  secret_assets: "key-round",
  frp_tunnels: "network",
};

/** 将文件来源与归档属性排在同一行，文件名过长时保留完整悬停提示。 */
export function ArchiveSummary({
  manifest,
  filename,
}: {
  manifest: RestoreUpload["manifest"];
  filename?: string;
}) {
  const { t, locale } = useI18n();
  const name = filename || t("backup.previewTitle");
  return (
    <section className="ops-archive-summary" aria-label={t("backup.uploadedArchiveTitle")}>
      <div className="ops-archive-file">
        <OpsIcon name={filename ? "file-search" : "hard-drive-download"} decorative size={22} />
        <div>
          <h3 title={name}>{name}</h3>
          <p>
            <span>
              {t("backup.appVersionLabel")} {manifest.applicationVersion}
            </span>
            <span>
              {t("backup.schemaVersionLabel")} {manifest.schemaVersion}
            </span>
            {filename && manifest.createdAt && (
              <span>
                {t("backup.archiveCreatedAt")} {formatArchiveTimestamp(manifest.createdAt, locale)}
              </span>
            )}
          </p>
        </div>
      </div>
      <dl>
        <div>
          <dt>{t("backup.archiveContainsSecrets")}</dt>
          <dd>{t(manifest.includesSensitiveData ? "backup.boolYes" : "backup.boolNo")}</dd>
        </div>
        <div>
          <dt>{t("backup.archiveContainsLogs")}</dt>
          <dd>{t(manifest.includesLogsAndAudit ? "backup.boolYes" : "backup.boolNo")}</dd>
        </div>
      </dl>
    </section>
  );
}

export function ReviewScopes({ scopes, title }: { scopes: BackupScope[]; title: string }) {
  const { t } = useI18n();
  return (
    <section className="ops-restore-section">
      <h3>
        {title}
        <small>{t("maintenance.countKinds", { count: scopes.length })}</small>
      </h3>
      <ul className="ops-review-scopes">
        {scopes.map((scope) => (
          <li key={scope}>
            <OpsIcon decorative name={scopeIcons[scope]} size={16} />
            {formatScopeLabel(scope, t)}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BackupExportReview({ preview }: { preview: BackupPreview }) {
  const { t } = useI18n();
  const { manifest } = preview;
  return (
    <>
      <BackupDiagnosticBanners blockers={preview.blockers} warnings={preview.warnings} />
      <ArchiveSummary manifest={manifest} />
      <ReviewScopes scopes={manifest.effectiveScopes} title={t("backup.effectiveScopesLabel")} />
      <BackupDependencyList
        dependencies={manifest.dependencyReasons}
        title={t("backup.dependenciesTitle")}
      />
      <MaintenanceCounts
        counts={manifest.recordCounts}
        title={t("backup.recordCountsTitle")}
        emptyLabel={t("backup.noExportRecords")}
      />
    </>
  );
}
