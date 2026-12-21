import { IqujiAlert, IqujiButton, IqujiLoadingState } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PluginInstance } from "@/contracts/plugins";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { useOpenOperationLog, useOperationLogOpen } from "@/shared/ui/operation-log-drawer";
import { previewCertificateHandover, requestCertificateHandover } from "./certificate-handover-api";
import "./certificate-handover.css";

/** 接管入口只预检；用户核对整组证书后才创建并确认维护操作。 */
export function CertificateHandover({
  instance,
  serverName,
  onClose,
}: {
  instance: PluginInstance;
  serverName: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const operation = useConfirmedOperation();
  const openLog = useOpenOperationLog();
  const logOpen = useOperationLogOpen();
  const preview = useQuery({
    queryKey: ["certificate-handover-preview", instance.serverId, instance.id],
    queryFn: () => previewCertificateHandover(instance.serverId, instance.id),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const snapshot = preview.data;
  const targetMatches =
    snapshot?.serverId === instance.serverId && snapshot?.pluginInstanceId === instance.id;
  const submit = useMutation({
    mutationFn: () => {
      if (!snapshot || !targetMatches) throw new Error("CERTIFICATE_HANDOVER_REVISION_CHANGED");
      return operation.submit({
        action: "handover_gateway_certificates",
        targetKind: "server",
        targetId: instance.serverId,
        label: t("certificateHandover.title"),
        create: (key) =>
          requestCertificateHandover(
            instance.serverId,
            {
              pluginInstanceId: instance.id,
              revision: snapshot.revision,
            },
            key,
          ),
      });
    },
    onSuccess: (run) => {
      onClose();
      void client.invalidateQueries({ queryKey: ["certificates"] });
      openLog(run.id);
    },
  });
  const cancel = useMutation({
    mutationFn: async () => {
      if (operation.operationId) await operation.cancelPending();
      operation.reset();
      onClose();
      submit.reset();
    },
  });
  const busy = preview.isFetching || submit.isPending || cancel.isPending;
  return (
    <IqujiConfirmDialog
      open={!logOpen}
      title={t("certificateHandover.title")}
      description={serverName}
      width="min(92vw, 680px)"
      layout="compact"
      confirmLabel={t("certificateHandover.confirm")}
      cancelLabel={t("common.cancel")}
      closeLabel={t("common.close")}
      confirmDisabled={!snapshot || !targetMatches || busy || preview.isError}
      confirmLoading={submit.isPending}
      mandatory={busy}
      onOpenChange={(next) => {
        if (!next && !busy) cancel.mutate();
      }}
      onConfirm={() => {
        if (!busy && snapshot && targetMatches && !preview.isError) submit.mutate();
      }}
    >
      {preview.isFetching ? <IqujiLoadingState label={t("certificateHandover.checking")} /> : null}
      {preview.error ? (
        <IqujiAlert tone="danger" title={t("certificateHandover.previewFailed")}>
          <p>{errorMessage(preview.error, t)}</p>
          <IqujiButton compact variant="secondary" onClick={() => void preview.refetch()}>
            {t("common.retry")}
          </IqujiButton>
        </IqujiAlert>
      ) : null}
      {snapshot && !preview.isFetching && !preview.isError ? (
        <div className="ops-form-stack">
          <p>
            {t("certificateHandover.ownerChange", { server: serverName, instance: instance.id })}
          </p>
          <IqujiAlert tone="warning" title={t("certificateHandover.maintenance")}>
            {t("certificateHandover.impact", { seconds: snapshot.outageBudgetSeconds })}
          </IqujiAlert>
          <ul className="ops-certificate-handover__list">
            {snapshot.certificates.map((certificate) => (
              <li key={certificate.id}>
                <strong>{certificate.name || certificate.domains.join(", ")}</strong>
                <span>{certificate.domains.join(", ")}</span>
                <dl>
                  <div>
                    <dt>{t("certificateHandover.previousOwner")}</dt>
                    <dd>Traefik</dd>
                  </div>
                  <div>
                    <dt>{t("certificateWorkspace.fingerprint")}</dt>
                    <dd>
                      <code>{certificate.fingerprint}</code>
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <p className="ops-muted">{t("certificateHandover.preserve")}</p>
          {submit.error || cancel.error ? (
            <IqujiAlert tone="danger" title={t("common.opFailed")}>
              {errorMessage(submit.error ?? cancel.error, t)}
            </IqujiAlert>
          ) : null}
        </div>
      ) : null}
    </IqujiConfirmDialog>
  );
}
