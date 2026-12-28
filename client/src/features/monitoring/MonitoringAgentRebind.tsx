import { IqujiButton, IqujiSelect } from "@iquji-community/web-component";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { OperationRun } from "@/contracts/types";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FormDialog } from "@/shared/ui/form-dialog";
import { useOperationLogOpen } from "@/shared/ui/operation-log-drawer";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";

type Candidate = {
  recovery?: MonitoringAgentRebindPreview;
  id: string;
  serverId: string;
  version?: string;
  installedAt?: string;
};
export type MonitoringAgentRebindPreview = {
  sourceAgentId: string;
  oldServerId: string;
  serverId: string;
  revision: string;
  fingerprint: string;
  version: string;
  wasRunning: boolean;
  recoveryOperationId?: string;
};

/** 历史身份只在核实远端配置后重绑定；打开对话框不发起 SSH 或写入操作。 */
export function MonitoringAgentRebind({
  serverId,
  onClose,
}: {
  serverId: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const logOpen = useOperationLogOpen();
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<MonitoringAgentRebindPreview>();
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const operation = useConfirmedOperation();
  const candidates = useQuery({
    queryKey: ["monitoring-rebind-candidates", serverId],
    queryFn: () =>
      fetchJson<{ items: Candidate[] }>(
        `monitoring/agents/rebind-candidates?serverId=${encodeURIComponent(serverId)}`,
      ),
  });
  const check = async () => {
    setChecking(true);
    setFailure(undefined);
    setPreview(undefined);
    try {
      const recovery = candidates.data?.items.find((item) => item.id === source)?.recovery;
      if (recovery) {
        setPreview(recovery);
        return;
      }
      setPreview(
        await fetchJson<MonitoringAgentRebindPreview>("monitoring/agents/rebind-preview", {
          method: "POST",
          body: JSON.stringify({ serverId, sourceAgentId: source }),
        }),
      );
    } catch (error) {
      setFailure(error);
    } finally {
      setChecking(false);
    }
  };
  const confirm = async () => {
    if (!preview) return;
    try {
      await operation.submit({
        action: "rebind_monitoring_agent",
        targetKind: "server",
        targetId: serverId,
        label: t("monitoringRebind.title"),
        create: (requestKey) =>
          fetchJson<OperationRun>("monitoring/agents/rebind", {
            method: "POST",
            body: JSON.stringify({
              serverId,
              sourceAgentId: source,
              revision: preview.revision,
              recoveryOperationId: preview.recoveryOperationId,
              requestKey,
            }),
          }),
      });
      onClose();
      setPreview(undefined);
      setSource("");
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <FormDialog
      open={!logOpen}
      closeLabel={t("common.close")}
      onOpenChange={(value) => {
        if (!value && !checking && !operation.isPending) onClose();
      }}
      title={t("monitoringRebind.title")}
      actions={
        <>
          <IqujiButton
            variant="secondary"
            disabled={checking || operation.isPending}
            onClick={onClose}
          >
            {t("common.cancel")}
          </IqujiButton>
          {preview ? (
            <IqujiButton disabled={operation.isPending} onClick={() => void confirm()}>
              {t("monitoringRebind.confirm")}
            </IqujiButton>
          ) : (
            <IqujiButton disabled={!source || checking} onClick={() => void check()}>
              {t(
                candidates.data?.items.find((item) => item.id === source)?.recovery
                  ? "monitoringRebind.recover"
                  : "monitoringRebind.check",
              )}
            </IqujiButton>
          )}
        </>
      }
    >
      <div className="ops-stack">
        <p>{t("monitoringRebind.description")}</p>
        <IqujiSelect
          aria-label={t("monitoringRebind.source")}
          value={source || null}
          disabled={checking || operation.isPending}
          options={(candidates.data?.items ?? []).map((item) => ({
            value: item.id,
            label: `${item.id} · ${item.serverId}`,
          }))}
          onValueChange={(value) => {
            setSource(value ?? "");
            setPreview(undefined);
            setFailure(undefined);
          }}
        />
        {candidates.isSuccess && !candidates.data.items.length ? (
          <p>{t("monitoringRebind.none")}</p>
        ) : null}
        {preview ? (
          <>
            <dl className="ops-detail-facts">
              <dt>{t("monitoringRebind.oldIdentity")}</dt>
              <dd>{preview.oldServerId}</dd>
              <dt>{t("monitoringRebind.newIdentity")}</dt>
              <dd>{preview.serverId}</dd>
              <dt>{t("monitoringRebind.fingerprint")}</dt>
              <dd>{preview.fingerprint}</dd>
            </dl>
            <p>
              {t(
                preview.recoveryOperationId
                  ? "monitoringRebind.recoveryImpact"
                  : "monitoringRebind.impact",
              )}
            </p>
          </>
        ) : null}
        {failure || candidates.error ? (
          <RequestErrorNotice
            title={t("monitoringRebind.failed")}
            message={errorMessage(failure ?? candidates.error, t)}
          />
        ) : null}
      </div>
    </FormDialog>
  );
}
