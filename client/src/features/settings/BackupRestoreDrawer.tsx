import { IqujiButton, IqujiDiagnosticBanner } from "@iquji-community/web-component";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { toOperationRun } from "@/shared/operations/task-response";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  type BackupScope,
  executeRestore,
  previewRestore,
  type RestorePreview,
  type RestoreUpload,
  uploadRestore,
} from "./api";
import {
  BackupRestoreOptions,
  BackupRestoreReview,
  type ConflictPolicy,
} from "./BackupRestoreSteps";
import { BackupRestoreUpload } from "./BackupRestoreUpload";
import { MaintenanceStepDialog } from "./MaintenanceStepDialog";
import "./backup-maintenance.css";
import "./backup-restore.css";

type RestoreStepId = "upload" | "scope" | "execute";

type BackupRestoreDrawerProps = {
  open: boolean;
  onClose: () => void;
};

function scrollToStepStart(element: HTMLDivElement | null) {
  element?.parentElement?.scrollTo({ top: 0 });
}

/** 分步完成文件解析、范围与冲突策略配置、影响核验与提交。 */
export function BackupRestoreDrawer({ open, onClose }: BackupRestoreDrawerProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useOperationNotice(t("backup.restoreRowLabel"));
  const operation = useConfirmedOperation();

  const [step, setStep] = useState<RestoreStepId>("upload");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [uploadResult, setUploadResult] = useState<RestoreUpload | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<BackupScope[]>([]);
  const [includeLogsAndAudit, setIncludeLogsAndAudit] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>("abort_on_conflict");
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const busy = uploading || previewing || operation.isPending;

  // 文件或口令变化后，原归档和预览不能再用于直接跳步执行。
  const invalidateArchive = () => {
    setUploadResult(null);
    setSelectedScopes([]);
    setIncludeLogsAndAudit(false);
    setConflictPolicy("abort_on_conflict");
    setPreview(null);
    setErrorMsg(null);
    operation.reset();
  };

  const resetAll = () => {
    setStep("upload");
    setSelectedFile(null);
    setPassphrase("");
    invalidateArchive();
  };

  const handleClose = () => {
    if (busy) return;
    resetAll();
    onClose();
  };

  const handleUpload = async () => {
    if (!selectedFile || busy) return;
    invalidateArchive();
    setUploading(true);
    try {
      const uploaded = await uploadRestore(selectedFile, passphrase);
      const initialScopes =
        uploaded.manifest.effectiveScopes.length > 0
          ? uploaded.manifest.effectiveScopes
          : uploaded.manifest.requestedScopes;
      setUploadResult(uploaded);
      setSelectedScopes([...initialScopes]);
      setIncludeLogsAndAudit(uploaded.manifest.includesLogsAndAudit);
      setPreview(null);
      setStep("scope");
    } catch (error) {
      setErrorMsg(errorMessage(error, t));
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async () => {
    if (!uploadResult || !selectedScopes.length || busy) return;
    setPreview(null);
    setPreviewing(true);
    setErrorMsg(null);
    try {
      const next = await previewRestore({
        uploadId: uploadResult.uploadId,
        options: {
          requestedScopes: selectedScopes,
          includeLogsAndAudit,
          conflictPolicy,
        },
      });
      setPreview(next);
      setStep("execute");
    } catch (error) {
      setErrorMsg(errorMessage(error, t));
    } finally {
      setPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!uploadResult || !preview || preview.blockers.length || busy) return;
    setErrorMsg(null);
    try {
      const action =
        conflictPolicy === "overwrite_selected" ? "restore_backup_overwrite" : "restore_backup";
      await operation.submit({
        action,
        targetKind: "backup_restore",
        targetId: uploadResult.uploadId,
        label: t("backup.restoreActionLabel"),
        create: async (requestKey) =>
          toOperationRun(
            await executeRestore(
              {
                uploadId: uploadResult.uploadId,
                options: {
                  requestedScopes: selectedScopes,
                  includeLogsAndAudit,
                  conflictPolicy,
                },
                previewDigest: preview.previewDigest,
              },
              requestKey,
            ),
          ),
      });
      await queryClient.invalidateQueries();
      resetAll();
      onClose();
      notice(t("backup.restoreSucceededNotice"));
    } catch (error) {
      setErrorMsg(errorMessage(error, t));
    }
  };

  const steps = [
    {
      id: "upload" as const,
      label: t("backup.stepUpload"),
      completed: step !== "upload" && uploadResult !== null,
    },
    {
      id: "scope" as const,
      label: t("backup.stepOptions"),
      disabled: uploadResult === null,
      completed: step === "execute" && preview !== null,
    },
    {
      id: "execute" as const,
      label: t("backup.stepConfirm"),
      disabled: preview === null,
    },
  ];

  const navigate = (next: RestoreStepId) => {
    if (busy || step === next) return;
    setErrorMsg(null);
    setStep(next);
  };

  const renderFooter = () => {
    if (step === "upload") {
      return (
        <>
          <IqujiButton variant="secondary" disabled={busy} onClick={handleClose}>
            {t("common.cancel")}
          </IqujiButton>
          <IqujiButton
            disabled={!selectedFile || busy}
            loading={uploading}
            onClick={() => void handleUpload()}
            variant="primary"
          >
            {t("backup.uploadAndVerifyBtn")}
          </IqujiButton>
        </>
      );
    }
    if (step === "scope") {
      return (
        <>
          <IqujiButton disabled={busy} onClick={() => navigate("upload")} variant="secondary">
            {t("backup.prevStepBtn")}
          </IqujiButton>
          <IqujiButton
            disabled={selectedScopes.length === 0 || busy}
            loading={previewing}
            onClick={() => void handlePreview()}
            variant="primary"
          >
            {t("backup.previewRestoreBtn")}
          </IqujiButton>
        </>
      );
    }
    return (
      <>
        <IqujiButton disabled={busy} onClick={() => navigate("scope")} variant="secondary">
          {t("backup.prevStepBtn")}
        </IqujiButton>
        <IqujiButton
          key="execute"
          disabled={!preview || preview.blockers.length > 0 || busy}
          loading={operation.isPending}
          onClick={() => void handleExecute()}
          variant="primary"
        >
          {t("backup.executeRestoreBtn")}
        </IqujiButton>
      </>
    );
  };

  const hint =
    step === "upload"
      ? undefined
      : t("backup.restoringCount", {
          count:
            step === "execute" && preview ? preview.selectedScopes.length : selectedScopes.length,
        });
  return (
    <MaintenanceStepDialog<RestoreStepId>
      className="ops-backup-restore"
      title={t("backup.restoreDrawerTitle")}
      tag="RESTORE"
      open={open}
      busy={busy}
      onClose={handleClose}
      hint={hint}
      ready={Boolean(!errorMsg && selectedScopes.length && !preview?.blockers.length)}
      navigation={{
        label: t("backup.stepsAriaLabel"),
        steps,
        value: step,
        onChange: navigate,
      }}
      actions={renderFooter()}
    >
      <div key={step} ref={scrollToStepStart} className="ops-form-stack ops-restore-body">
        {errorMsg && step !== "execute" && <IqujiDiagnosticBanner title={errorMsg} tone="danger" />}

        {step === "upload" ? (
          <BackupRestoreUpload
            key={open ? "open" : "closed"}
            file={selectedFile}
            passphrase={passphrase}
            disabled={busy}
            onFileChange={(file) => {
              invalidateArchive();
              setSelectedFile(file);
              if (selectedFile) setPassphrase("");
            }}
            onPassphraseChange={(value) => {
              if (uploadResult || errorMsg) invalidateArchive();
              setPassphrase(value);
            }}
          />
        ) : null}

        {step === "scope" && uploadResult && selectedFile && (
          <BackupRestoreOptions
            manifest={uploadResult.manifest}
            filename={selectedFile.name}
            selected={selectedScopes}
            busy={busy}
            includeLogs={includeLogsAndAudit}
            policy={conflictPolicy}
            onScopesChange={(scopes) => {
              setSelectedScopes(scopes);
              setPreview(null);
            }}
            onLogsChange={(include) => {
              setIncludeLogsAndAudit(include);
              setPreview(null);
            }}
            onPolicyChange={(policy) => {
              setConflictPolicy(policy);
              setPreview(null);
            }}
          />
        )}

        {step === "execute" && preview && selectedFile && (
          <BackupRestoreReview
            preview={preview}
            error={errorMsg}
            filename={selectedFile.name}
            includeLogs={includeLogsAndAudit}
            policy={conflictPolicy}
          />
        )}
      </div>
    </MaintenanceStepDialog>
  );
}
