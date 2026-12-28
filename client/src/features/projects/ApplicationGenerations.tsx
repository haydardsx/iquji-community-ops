import { IqujiBadge, IqujiButton, IqujiDiagnosticBanner } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useOperationActivity } from "@/shared/operations/activity";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { operationSchema } from "./schemas";
import "./ApplicationGenerations.css";

const generationSchema = z.object({
  id: z.string().min(1),
  phase: z.string(),
  recoveryRequired: z.boolean().optional(),
});
export const generationsSchema = z.object({
  applicationId: z.string(),
  current: generationSchema.optional(),
  previous: generationSchema.optional(),
  pending: generationSchema.optional(),
});

export function useGenerations(applicationId: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ["application-generations", applicationId],
    queryFn: async () =>
      generationsSchema.parse(await fetchJson(`deployments/${applicationId}/generations`)),
    refetchInterval: 5000,
  });
}

type Action = "cleanup" | "recover";
type Snapshot = Pick<ReturnType<typeof useGenerations>, "data" | "error" | "refetch">;

export function ApplicationGenerations({
  applicationId,
  snapshot,
}: {
  applicationId: string;
  snapshot: Snapshot;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<{ id: string; action: Action }>();
  const operation = useConfirmedOperation();
  const { items: operations } = useOperationActivity();
  const { current, previous, pending } = snapshot.data ?? {};
  if (!snapshot.error && !current && !previous && !pending) return null;

  const active = operations.find(
    (run) =>
      run.active &&
      run.scope.applicationId === applicationId &&
      [
        "deploy_application",
        "request_jenkins_release",
        "recover_application_generation",
        "cleanup_application_generation",
      ].includes(run.action),
  );
  const items = [current, pending, previous].filter((item) => item !== undefined);
  const rows = items.map((item) => {
    const needsRecovery = item === pending || (item === current && item.recoveryRequired);
    const processing =
      active &&
      (needsRecovery || (item === previous && active.action === "cleanup_application_generation"));
    const checking =
      item === pending &&
      item.phase === "checking" &&
      active?.action !== "cleanup_application_generation";
    const label =
      item === current
        ? t("projects.generationsCurrent")
        : item === previous
          ? t("projects.generationsPrevious")
          : t("projects.generationsCandidate");
    const canRecover = !active && needsRecovery;
    const canClean = !active && item !== current;
    return { item, label, checking, processing, canRecover, canClean };
  });
  const target = rows.find(
    ({ item, canRecover, canClean }) =>
      item.id === selected?.id && (selected.action === "recover" ? canRecover : canClean),
  );
  const recovering = selected?.action === "recover";
  const choose = (id: string, action: Action) => {
    operation.reset();
    setSelected({ id, action });
  };
  const submit = async () => {
    if (!target || !selected) return;
    try {
      await operation.submit({
        action: recovering ? "recover_application_generation" : "cleanup_application_generation",
        targetKind: "application",
        targetId: applicationId,
        label: recovering ? t("projects.generationsRecover") : t("projects.generationsCleanup"),
        create: async (requestKey) =>
          operationSchema.parse(
            await fetchJson(`deployments/${applicationId}/generations/${selected.action}`, {
              method: "POST",
              requestKey,
              body: { generationId: selected.id },
            }),
          ),
      });
      setSelected(undefined);
      void snapshot.refetch();
    } catch {
      /* 统一操作反馈保留失败与重试信息。 */
    }
  };

  return (
    <section className="ops-runtime-generations" aria-label={t("projects.generationsTitle")}>
      {snapshot.error && (
        <IqujiDiagnosticBanner
          compact
          tone="danger"
          title={t("projects.generationsLoadFailed")}
          description={errorMessage(snapshot.error, t)}
        />
      )}
      {rows.map(({ item, label, checking, processing, canClean, canRecover }) => (
        <div className="ops-runtime-generation" key={item.id}>
          <div className="ops-runtime-generation__status">
            <span>{label}</span>
            <RecordSnippet inline alwaysCopy value={item.id} label={label} truncateLength={20} />
            {processing ? (
              <IqujiBadge tone="info">
                {t(checking ? "projects.generationsChecking" : "projects.buildPhaseProcessing")}
              </IqujiBadge>
            ) : item === previous ? (
              <span className="ops-runtime-generation__hint">
                {t("projects.generationsEntryHint")}
              </span>
            ) : canRecover ? (
              <IqujiBadge tone="warning">{t("projects.generationsPending")}</IqujiBadge>
            ) : (
              <IqujiBadge tone="success">{t("projects.generationsReady")}</IqujiBadge>
            )}
          </div>
          {(canRecover || canClean) && (
            <div className="ops-runtime-generation__actions">
              {canClean && (
                <IqujiButton
                  compact
                  data-ops-guide-action="application_generation_cleanup"
                  disabled={operation.isPending || !!snapshot.error}
                  variant="ghost"
                  onClick={() => choose(item.id, "cleanup")}
                >
                  {t("projects.generationsCleanup")}
                </IqujiButton>
              )}
              {canRecover && (
                <IqujiButton
                  compact
                  data-ops-guide-action="application_generation_recover"
                  disabled={operation.isPending || !!snapshot.error}
                  variant="secondary"
                  onClick={() => choose(item.id, "recover")}
                >
                  {t("projects.generationsRecover")}
                </IqujiButton>
              )}
            </div>
          )}
        </div>
      ))}
      <IqujiConfirmDialog
        open={Boolean(target) && !snapshot.error}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
        title={
          recovering ? t("projects.generationsRecoverTitle") : t("projects.generationsCleanupTitle")
        }
        description={
          recovering ? t("projects.generationsRecoverDesc") : t("projects.generationsCleanupDesc")
        }
        closeLabel={t("projects.generationsCloseConfirm")}
        cancelLabel={t("common.cancel")}
        confirmLabel={
          recovering
            ? t("projects.generationsConfirmRecover")
            : t("projects.generationsConfirmCleanup")
        }
        confirmLoading={operation.isPending}
        onConfirm={() => void submit()}
      />
    </section>
  );
}
