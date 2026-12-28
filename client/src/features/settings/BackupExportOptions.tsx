import { IqujiButton, IqujiInput, IqujiSwitch } from "@iquji-community/web-component";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { type BackupOptions, type BackupScope, backupScopeValues } from "./api";
import { BackupScopePicker } from "./BackupScopePicker";
import { BackupSpecs } from "./backup-maintenance-ui";
import "./backup-export-options.css";

export const MIN_PASSPHRASE_LENGTH = 12;

type ExportOptionsProps = {
  options: BackupOptions;
  passphrase: string;
  busy: boolean;
  onChange: (options: BackupOptions) => void;
  onPassphraseChange: (value: string) => void;
};

function toggleWithEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter" || event.repeat) return;
  event.preventDefault();
  event.currentTarget.click();
}

function ExportPassphrase({
  passphrase,
  busy,
  onPassphraseChange,
}: Pick<ExportOptionsProps, "passphrase" | "busy" | "onPassphraseChange">) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  // 与服务端按 Unicode 码点计数的规则保持一致。
  const length = Array.from(passphrase).length;
  const ready = length >= MIN_PASSPHRASE_LENGTH;

  return (
    <div className="ops-export-password">
      <div className="ops-restore-passphrase">
        <OpsIcon decorative name="lock" size={14} />
        <IqujiInput
          id="ops-backup-export-passphrase"
          ref={input}
          aria-label={t("backup.passphraseLabel")}
          aria-describedby="ops-export-passphrase-note"
          aria-invalid={length > 0 && !ready}
          autoComplete="new-password"
          disabled={busy}
          minLength={MIN_PASSPHRASE_LENGTH}
          required
          spellCheck={false}
          onChange={(event) => onPassphraseChange(event.currentTarget.value)}
          placeholder={t("backup.passphrasePlaceholder")}
          type={visible ? "text" : "password"}
          value={passphrase}
        />
        <IqujiButton
          compact
          variant="ghost"
          disabled={busy}
          aria-controls="ops-backup-export-passphrase"
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {t(visible ? "backup.hidePassphrase" : "backup.showPassphrase")}
        </IqujiButton>
      </div>
      <div id="ops-export-passphrase-note" className="ops-export-password__note">
        <span>{t("backup.passphraseUsage")}</span>
        <span aria-live="polite" data-ready={ready}>
          {t("backup.passphraseCount", {
            count: Math.min(length, MIN_PASSPHRASE_LENGTH),
            minimum: MIN_PASSPHRASE_LENGTH,
          })}
        </span>
      </div>
    </div>
  );
}

export function BackupExportOptions({
  options,
  passphrase,
  busy,
  onChange,
  onPassphraseChange,
}: ExportOptionsProps) {
  const { t } = useI18n();
  const { requestedScopes, includeSensitiveData, includeLogsAndAudit } = options;
  const setScopes = (scopes: BackupScope[]) => onChange({ ...options, requestedScopes: scopes });

  return (
    <>
      <section className="ops-restore-section">
        <BackupScopePicker
          title={t("backup.scopeTitle")}
          scopes={backupScopeValues}
          selected={requestedScopes}
          disabled={busy}
          onChange={setScopes}
        />
        <div className="ops-backup-note">
          <OpsIcon decorative name="circle-info" size={14} strokeWidth={1.7} />
          <span>{t("backup.scopeDesc")}</span>
        </div>
      </section>
      <section className="ops-restore-section">
        <h3>
          <span aria-hidden="true">02</span>
          {t("backup.optionsSectionTitle")}
        </h3>
        <div className="ops-backup-options">
          <div className="ops-backup-option ops-export-extra">
            <IqujiSwitch
              checked={includeSensitiveData}
              disabled={busy}
              onKeyDown={toggleWithEnter}
              description={t("backup.includeSecretsDesc")}
              label={
                <>
                  {t("backup.includeSecrets")}
                  <small>{t("backup.encryptionTag")}</small>
                </>
              }
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                if (!checked) onPassphraseChange("");
                onChange({ ...options, includeSensitiveData: checked });
              }}
            />
            {includeSensitiveData && (
              <ExportPassphrase
                passphrase={passphrase}
                busy={busy}
                onPassphraseChange={onPassphraseChange}
              />
            )}
          </div>
          <div className="ops-backup-option ops-export-extra">
            <IqujiSwitch
              checked={includeLogsAndAudit}
              disabled={busy}
              onKeyDown={toggleWithEnter}
              description={t("backup.includeLogsDesc")}
              label={t("backup.includeLogs")}
              onChange={(event) =>
                onChange({ ...options, includeLogsAndAudit: event.currentTarget.checked })
              }
            />
          </div>
          <BackupSpecs
            items={[
              [t("backup.formatLabel"), ".iquops-backup"],
              [
                t("backup.modeLabel"),
                t(includeSensitiveData ? "backup.encryptedMode" : "backup.redactedMode"),
              ],
              [t("backup.dependencyLabel"), t("backup.dependenciesAuto")],
            ]}
          />
        </div>
      </section>
    </>
  );
}
