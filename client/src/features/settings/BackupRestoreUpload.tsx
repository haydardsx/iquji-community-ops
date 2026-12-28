import { IqujiButton, IqujiInput } from "@iquji-community/web-component";
import { useRef, useState } from "react";
import { useI18n } from "@/shared/i18n";
import { formatFileSize } from "@/shared/ui/file-selector";
import { OpsIcon } from "@/shared/ui/ops-icon";
import "./backup-restore-upload.css";

type BackupRestoreUploadProps = {
  file: File | null;
  passphrase: string;
  disabled: boolean;
  onFileChange: (file: File | null) => void;
  onPassphraseChange: (passphrase: string) => void;
};

export function BackupRestoreUpload({
  file,
  passphrase,
  disabled,
  onFileChange,
  onPassphraseChange,
}: BackupRestoreUploadProps) {
  const { t } = useI18n();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(false);
  const choose = (next: File | null) => {
    if (disabled) return;
    setVisible(false);
    onFileChange(next);
    if (picker.current) picker.current.value = "";
  };

  const pickFile = () => picker.current?.click();

  return (
    <>
      <section className="ops-restore-section">
        <h3>
          <span aria-hidden="true">01</span>
          {t("backup.selectFileLabel")}
          <small>.iquops-backup</small>
        </h3>
        <IqujiInput
          hidden
          ref={picker}
          type="file"
          accept=".iquops-backup,.iquops"
          aria-label={t("backup.selectFileAria")}
          disabled={disabled}
          onChange={(event) => {
            const selected = event.currentTarget.files?.[0];
            if (selected) choose(selected);
          }}
        />
        <section
          aria-label={t("backup.selectFileLabel")}
          className="ops-restore-upload"
          data-selected={Boolean(file)}
          data-dragging={dragging}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const selected = event.dataTransfer.files[0];
            if (selected) choose(selected);
          }}
        >
          {file ? (
            <div className="ops-restore-selection">
              <span className="ops-restore-selection__badge">
                <OpsIcon decorative name="check" size={16} strokeWidth={2} />
              </span>
              <div className="ops-restore-selection__info" role="status">
                <code title={file.name}>{file.name}</code>
                <span>
                  {formatFileSize(file.size)} · {t("backup.readyToParse")}
                </span>
              </div>
              <div className="ops-restore-selection__actions">
                <IqujiButton
                  compact
                  variant="ghost"
                  title={file.name}
                  disabled={disabled}
                  onClick={pickFile}
                >
                  {t("backup.reselectFile")}
                </IqujiButton>
                <IqujiButton
                  compact
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => choose(null)}
                >
                  {t("common.remove")}
                </IqujiButton>
              </div>
            </div>
          ) : (
            <IqujiButton
              allowLabelWrap
              aria-label={t("backup.selectFileAria")}
              aria-describedby="ops-restore-format"
              className="ops-restore-pick"
              disabled={disabled}
              variant="ghost"
              onClick={pickFile}
            >
              <span className="ops-restore-pick__icon">
                <OpsIcon decorative name="upload" size={18} strokeWidth={1.7} />
              </span>
              <strong>{t("backup.dropArchive")}</strong>
              <span className="ops-restore-pick__formats" id="ops-restore-format">
                <span>{t("backup.archiveFormat")}</span>
                <code>.iquops-backup</code>
                <span aria-hidden="true">·</span>
                <span>{t("backup.uploadLimit")}</span>
              </span>
            </IqujiButton>
          )}
        </section>
      </section>

      <section className="ops-restore-section">
        <h3>
          <span aria-hidden="true">02</span>
          <label htmlFor="ops-backup-restore-passphrase">
            {t("backup.restorePassphraseLabel")}
          </label>
          <small>{t("common.optional")}</small>
        </h3>
        <div className="ops-restore-passphrase">
          <OpsIcon decorative name="lock" size={15} strokeWidth={1.7} />
          <IqujiInput
            id="ops-backup-restore-passphrase"
            autoComplete="off"
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => onPassphraseChange(event.currentTarget.value)}
            placeholder={t("backup.restorePassphrasePlaceholder")}
            type={visible ? "text" : "password"}
            value={passphrase}
          />
          <IqujiButton
            compact
            variant="ghost"
            disabled={disabled}
            aria-controls="ops-backup-restore-passphrase"
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            {t(visible ? "backup.hidePassphrase" : "backup.showPassphrase")}
          </IqujiButton>
        </div>
      </section>
    </>
  );
}
