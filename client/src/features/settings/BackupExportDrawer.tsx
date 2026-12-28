import { IqujiButton, IqujiDiagnosticBanner } from "@iquji-community/web-component";
import { useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  type BackupOptions,
  type BackupPreview,
  backupScopeValues,
  downloadBackup,
  previewBackup,
} from "./api";
import { BackupExportOptions, MIN_PASSPHRASE_LENGTH } from "./BackupExportOptions";
import { BackupExportReview } from "./BackupReview";
import { MaintenanceStepDialog } from "./MaintenanceStepDialog";
import "./backup-maintenance.css";
import "./backup-restore.css";
import "./backup-export.css";

type BackupExportDrawerProps = {
  open: boolean;
  onClose: () => void;
};

function scrollToStepStart(element: HTMLDivElement | null) {
  element?.parentElement?.scrollTo({ top: 0 });
}

/** 导出选项只用于预览，口令仅在下载加密备份时提交。 */
export function BackupExportDrawer({ open, onClose }: BackupExportDrawerProps) {
  const { t } = useI18n();
  const notice = useOperationNotice(t("backup.exportRowLabel"));
  const [options, setOptions] = useState<BackupOptions>({
    requestedScopes: [...backupScopeValues],
    includeSensitiveData: false,
    includeLogsAndAudit: false,
  });
  const [passphrase, setPassphrase] = useState("");
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const busy = previewing || downloading;

  const { requestedScopes, includeSensitiveData, includeLogsAndAudit } = options;
  const needsPassphrase =
    includeSensitiveData && Array.from(passphrase).length < MIN_PASSPHRASE_LENGTH;
  const canPreview = requestedScopes.length > 0 && !needsPassphrase && !busy;
  const canDownload = Boolean(preview && !preview.blockers.length && canPreview);
  const hint = !requestedScopes.length
    ? t("backup.emptyScopeHint")
    : needsPassphrase
      ? t("backup.passphraseTooShort")
      : [
          t("backup.selectedCount", { count: requestedScopes.length }),
          t(includeSensitiveData ? "backup.encryptedArchive" : "backup.redactedArchive"),
          includeLogsAndAudit && t("backup.logsIncluded"),
        ]
          .filter(Boolean)
          .join(" · ");
  const step = preview ? "review" : "options";
  const steps = [
    {
      id: "options" as const,
      label: t("backup.exportOptions"),
      completed: Boolean(preview),
    },
    {
      id: "review" as const,
      label: t("backup.exportReview"),
      disabled: !preview,
    },
  ];

  // 返回选项时作废旧摘要，下次进入核对步骤必须重新获取预览。
  const editOptions = () => {
    setPreview(null);
    setErrorMsg(null);
    setPassphrase("");
  };

  const handleClose = () => {
    if (busy) return;
    editOptions();
    onClose();
  };

  const handlePreview = async () => {
    if (!canPreview) return;
    setPreviewing(true);
    setErrorMsg(null);
    try {
      setPreview(await previewBackup(options));
    } catch (error) {
      setErrorMsg(errorMessage(error, t));
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownload = async () => {
    if (!preview || !canDownload) return;
    setDownloading(true);
    setErrorMsg(null);
    try {
      const { blob, filename } = await downloadBackup({
        options,
        previewDigest: preview.previewDigest,
        passphrase: includeSensitiveData ? passphrase : "",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      editOptions();
      onClose();
      notice(t("backup.exportSuccess"));
    } catch (error) {
      setErrorMsg(errorMessage(error, t));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <MaintenanceStepDialog
      className="ops-backup-restore ops-backup-export"
      open={open}
      busy={busy}
      title={t("backup.exportDrawerTitle")}
      tag="EXPORT"
      hint={hint}
      ready={preview ? canDownload : canPreview}
      navigation={{
        label: t("backup.exportStepsLabel"),
        steps,
        value: step,
        onChange: (next) => {
          if (!busy && preview && next === "options") editOptions();
        },
      }}
      actions={
        <>
          <IqujiButton
            disabled={busy}
            onClick={preview ? editOptions : handleClose}
            variant="secondary"
          >
            {t(preview ? "backup.prevStepBtn" : "common.cancel")}
          </IqujiButton>
          <IqujiButton
            disabled={preview ? !canDownload : !canPreview}
            loading={busy}
            onClick={() => void (preview ? handleDownload() : handlePreview())}
            variant="primary"
          >
            {t(preview ? "backup.downloadBtn" : "backup.previewBtn")}
          </IqujiButton>
        </>
      }
      onClose={handleClose}
    >
      <div key={step} ref={scrollToStepStart} className="ops-form-stack ops-restore-body">
        {errorMsg ? <IqujiDiagnosticBanner title={errorMsg} tone="danger" /> : null}
        {!preview ? (
          <BackupExportOptions
            options={options}
            busy={busy}
            passphrase={passphrase}
            onChange={(next) => {
              setOptions(next);
              setErrorMsg(null);
            }}
            onPassphraseChange={(value) => {
              setPassphrase(value);
              setErrorMsg(null);
            }}
          />
        ) : (
          <BackupExportReview preview={preview} />
        )}
      </div>
    </MaintenanceStepDialog>
  );
}
