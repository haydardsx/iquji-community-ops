import {
  IqujiButton,
  IqujiDiagnosticBanner,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import {
  type DataMaintenanceAction,
  type DataMaintenancePreview,
  executeDataMaintenance,
  previewDataMaintenance,
} from "./api";
import { resetClientAfterFactoryReset } from "./backup-maintenance-format";
import { BackupDiagnosticBanners } from "./backup-maintenance-ui";
import { MaintenanceImpact, MaintenanceNotice } from "./MaintenanceImpact";
import { MaintenancePhrase } from "./MaintenancePhrase";
import { MaintenanceStepDialog } from "./MaintenanceStepDialog";
import {
  type MaintenanceStep,
  maintenanceReady,
  maintenanceRequest,
} from "./maintenance-confirmation";
import "./data-maintenance.css";

type DataMaintenanceDialogProps = {
  action: DataMaintenanceAction | null;
  onClose: () => void;
  onFactoryResetComplete?: () => void;
};

/** 每次打开或切换维护动作都重新预检，避免跨动作复用确认短语和一次性凭证。 */
export function DataMaintenanceDialog(props: DataMaintenanceDialogProps) {
  return props.action ? (
    <MaintenanceFlow key={props.action} {...props} action={props.action} />
  ) : null;
}

function MaintenanceFlow({
  action,
  onClose,
  onFactoryResetComplete,
}: DataMaintenanceDialogProps & { action: DataMaintenanceAction }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useOperationNotice(t("maintenance.sectionTitle"));
  const reset = action === "factory_reset";
  const [step, setStep] = useState<MaintenanceStep>("review");
  const [check, setCheck] = useState({ action });
  const [preview, setPreview] = useState<DataMaintenancePreview | null>(null);
  const [failure, setFailure] = useState<{ title: string; message?: string }>();
  const [phrase, setPhrase] = useState("");
  const [executing, setExecuting] = useState(false);
  const pending = useRef(false);
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setPreview(null);
    setFailure(undefined);
    setPhrase("");
    setStep("review");
    void previewDataMaintenance(check.action).then(
      (result) => {
        if (!active) return;
        if (!maintenanceReady(check.action, result)) {
          setFailure({ title: t("maintenance.expired") });
          return;
        }
        setPreview(result);
      },
      (error) => {
        if (active) {
          setFailure({ title: t("maintenance.previewFailed"), message: errorMessage(error, t) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [check, t]);

  useEffect(() => {
    if (!preview || executing) return;
    const timer = setTimeout(() => {
      if (pending.current) return;
      setFailure({ title: t("maintenance.expired") });
      setPreview(null);
      setStep("review");
      setPhrase("");
    }, Date.parse(preview.expiresAt) - Date.now());
    return () => clearTimeout(timer);
  }, [preview, executing, t]);

  const blocked = Boolean(preview?.blockers.length);
  const canContinue = Boolean(preview && !failure && !blocked && !executing);
  const confirming = step === "confirm";
  const canConfirm = canContinue && Boolean(maintenanceRequest(action, step, preview, phrase));
  const goTo = (target: MaintenanceStep) => {
    if (executing || (target === "confirm" && !canContinue)) return;
    content.current?.parentElement?.scrollTo({ top: 0 });
    setStep(target);
  };

  async function confirm() {
    const request = maintenanceRequest(action, step, preview, phrase);
    if (!request || pending.current || !canContinue) return;
    pending.current = true;
    setExecuting(true);
    try {
      await executeDataMaintenance(action, request);
      if (reset) {
        resetClientAfterFactoryReset(queryClient);
        onClose();
        if (onFactoryResetComplete) onFactoryResetComplete();
        else window.location.assign("/");
        return;
      }
      await queryClient.invalidateQueries();
      onClose();
      notice(t("maintenance.clearLogsSuccess"));
    } catch (error) {
      // 服务端取出确认凭证即消费。失败后重新预检，不允许用旧凭证直接重试。
      setFailure({ title: t("maintenance.executeFailed"), message: errorMessage(error, t) });
      setStep("review");
      setPhrase("");
      setPreview(null);
    } finally {
      pending.current = false;
      setExecuting(false);
    }
  }

  return (
    <MaintenanceStepDialog<MaintenanceStep>
      className="ops-local-maintenance"
      busy={executing}
      onClose={() => {
        if (!pending.current) onClose();
      }}
      open
      title={t(reset ? "maintenance.factoryResetTitle" : "maintenance.clearLogsTitle")}
      tag={reset ? "FACTORY RESET" : t("maintenance.irreversible")}
      navigation={{
        label: t("maintenance.steps"),
        steps: [
          { id: "review", label: t("maintenance.review"), completed: confirming },
          { id: "confirm", label: t("maintenance.confirm"), disabled: !canContinue },
        ],
        value: step,
        onChange: goTo,
      }}
      actions={
        <>
          <IqujiButton disabled={executing} onClick={onClose} variant="secondary">
            {t("common.cancel")}
          </IqujiButton>
          {confirming ? (
            <>
              <IqujiButton disabled={executing} onClick={() => goTo("review")} variant="secondary">
                {t("backup.prevStepBtn")}
              </IqujiButton>
              <IqujiButton
                disabled={!canConfirm}
                loading={executing}
                onClick={() => void confirm()}
                variant="danger"
              >
                {t(
                  reset ? "maintenance.confirmFactoryResetBtn" : "maintenance.confirmClearLogsBtn",
                )}
              </IqujiButton>
            </>
          ) : failure || blocked ? (
            <IqujiButton onClick={() => setCheck({ action })}>
              {t("maintenance.refresh")}
            </IqujiButton>
          ) : (
            <IqujiButton disabled={!canContinue} onClick={() => goTo("confirm")}>
              {t("maintenance.next")}
            </IqujiButton>
          )}
        </>
      }
    >
      <div ref={content} className="ops-maintenance-content">
        {failure ? (
          <IqujiDiagnosticBanner
            title={failure.title}
            description={failure.message}
            tone="danger"
          />
        ) : preview ? (
          <>
            {blocked && <BackupDiagnosticBanners blockers={preview.blockers} warnings={[]} />}
            {confirming ? (
              <>
                <MaintenanceNotice action={action} warnings={preview.warnings} />
                <MaintenancePhrase
                  phrase={preview.confirmationPhrase}
                  input={phrase}
                  onChange={setPhrase}
                  disabled={executing}
                />
              </>
            ) : (
              <MaintenanceImpact preview={preview} />
            )}
          </>
        ) : (
          <IqujiLoadingState label={t("maintenance.loadingPreview")} />
        )}
      </div>
    </MaintenanceStepDialog>
  );
}
