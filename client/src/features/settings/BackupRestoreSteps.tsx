import { IqujiAlert, IqujiBadge, IqujiRadio, IqujiSwitch } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import type { BackupScope, RestorePreview, RestoreUpload } from "./api";
import { ArchiveSummary, ReviewScopes } from "./BackupReview";
import { BackupScopePicker } from "./BackupScopePicker";
import { BackupDependencyList, BackupDiagnosticBanners } from "./backup-maintenance-ui";
import "./backup-restore-steps.css";

export type ConflictPolicy = "abort_on_conflict" | "overwrite_selected";

type RestoreSettings = {
  filename: string;
  includeLogs: boolean;
  policy: ConflictPolicy;
};

type RestoreOptionsProps = RestoreSettings & {
  manifest: RestoreUpload["manifest"];
  selected: BackupScope[];
  busy: boolean;
  onScopesChange: (scopes: BackupScope[]) => void;
  onLogsChange: (value: boolean) => void;
  onPolicyChange: (policy: ConflictPolicy) => void;
};

export function BackupRestoreOptions({
  manifest,
  filename,
  selected,
  busy,
  includeLogs,
  policy,
  onScopesChange,
  onLogsChange,
  onPolicyChange,
}: RestoreOptionsProps) {
  const { t } = useI18n();
  const available = manifest.effectiveScopes.length
    ? manifest.effectiveScopes
    : manifest.requestedScopes;

  return (
    <>
      <ArchiveSummary filename={filename} manifest={manifest} />
      <section className="ops-restore-section">
        <BackupScopePicker
          title={t("backup.restoreScopesLabel")}
          scopes={available}
          selected={selected}
          disabled={busy}
          onChange={onScopesChange}
        />
      </section>
      <section className="ops-restore-section">
        <h3 id="ops-restore-policy">
          <span aria-hidden="true">02</span>
          {t("backup.conflictPolicyLabel")}
        </h3>
        <div
          className="ops-restore-policies"
          role="radiogroup"
          aria-labelledby="ops-restore-policy"
        >
          <IqujiRadio
            name="restore-conflict-policy"
            value="abort_on_conflict"
            checked={policy === "abort_on_conflict"}
            disabled={busy}
            onChange={() => onPolicyChange("abort_on_conflict")}
            label={t("backup.conflictAbort")}
            description={t("backup.conflictAbortDesc")}
          />
          <IqujiRadio
            name="restore-conflict-policy"
            value="overwrite_selected"
            checked={policy === "overwrite_selected"}
            disabled={busy}
            onChange={() => onPolicyChange("overwrite_selected")}
            label={t("backup.conflictOverwrite")}
            description={t("backup.conflictOverwriteAlert")}
          />
        </div>
        {manifest.includesLogsAndAudit && (
          <IqujiSwitch
            className="ops-restore-logs"
            checked={includeLogs}
            label={t("backup.restoreLogs")}
            description={t("backup.restoreIncludeLogsDesc")}
            disabled={busy}
            onChange={(event) => onLogsChange(event.currentTarget.checked)}
          />
        )}
      </section>
    </>
  );
}

/** 预检确认显示服务端计算的完整范围，归档总数不能代表本次恢复的记录数。 */
export function BackupRestoreReview({
  preview,
  error,
  filename,
  includeLogs,
  policy,
}: RestoreSettings & { preview: RestorePreview; error?: string | null }) {
  const { t } = useI18n();
  const blocked = Boolean(error || preview.blockers.length);
  const attention = Boolean(
    preview.conflicts.length || preview.warnings.length || preview.missingSecretRefs.length,
  );
  const state = blocked ? "blocked" : attention ? "warning" : "passed";
  const overwrite = policy === "overwrite_selected";
  return (
    <>
      <section className="ops-archive-summary" data-verification={state}>
        <div className="ops-archive-file" role="status">
          <OpsIcon
            decorative
            name={blocked ? "x-circle" : attention ? "circle-alert" : "check-circle"}
            size={23}
          />
          <div>
            <h3>
              {error ||
                t(
                  blocked
                    ? "backup.restoreBlocked"
                    : attention
                      ? "backup.restoreAttention"
                      : "backup.restoreNoConflictsTitle",
                )}
            </h3>
            <p title={filename}>{filename}</p>
          </div>
        </div>
        <dl>
          <div>
            <dt>{t("backup.conflictPolicyLabel")}</dt>
            <dd data-overwrite={overwrite}>
              {t(overwrite ? "backup.conflictOverwrite" : "backup.conflictStop")}
            </dd>
          </div>
          <div>
            <dt>{t("backup.restoreLogs")}</dt>
            <dd>{t(includeLogs ? "backup.boolYes" : "backup.boolNo")}</dd>
          </div>
        </dl>
      </section>

      <BackupDiagnosticBanners blockers={preview.blockers} warnings={preview.warnings} />
      <ReviewScopes scopes={preview.selectedScopes} title={t("backup.selectedScopesLabel")} />
      <BackupDependencyList
        dependencies={preview.dependencyReasons}
        title={t("backup.dependenciesTitle")}
      />

      {preview.conflicts.length > 0 && (
        <section className="ops-restore-section">
          <h3>
            {t("backup.conflictsTitle")}
            <small>{t("maintenance.countKinds", { count: preview.conflicts.length })}</small>
          </h3>
          <ul className="ops-restore-conflicts">
            {preview.conflicts.map((conflict) => (
              <li key={conflict.id}>
                <span>{conflict.summary || conflict.kind}</span>
                <code>{conflict.naturalKey}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.missingSecretRefs.length > 0 && (
        <IqujiAlert title={t("backup.missingSecretsTitle")} tone="warning">
          <span>{t("backup.missingSecretsDesc")}</span>
          <div className="ops-restore-refs">
            {preview.missingSecretRefs.map((ref) => (
              <IqujiBadge className="ops-font-mono" key={ref} tone="warning">
                {ref}
              </IqujiBadge>
            ))}
          </div>
        </IqujiAlert>
      )}
    </>
  );
}
