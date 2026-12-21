import { IqujiBadge, IqujiButton, IqujiDiagnosticBanner } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FieldHelp } from "@/shared/ui/field-help";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { SectionSkeleton } from "@/shared/ui/section-skeleton";
import { operationSchema } from "./schemas";

const generationSchema = z.object({
  id: z.string(),
  phase: z.string(),
  services: z.array(z.object({ slotKey: z.string(), serviceName: z.string() })),
  summary: z.string().optional(),
  recoveryRequired: z.boolean().optional(),
});
export const generationsSchema = z.object({
  applicationId: z.string(),
  current: generationSchema.optional(),
  previous: generationSchema.optional(),
  pending: generationSchema.optional(),
});

export function ApplicationGenerations({ applicationId }: { applicationId: string }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["application-generations", applicationId],
    queryFn: async () =>
      generationsSchema.parse(await fetchJson(`deployments/${applicationId}/generations`)),
    refetchInterval: 5000,
  });
  const [selected, setSelected] = useState<string>();
  const [mode, setMode] = useState<"cleanup" | "recover">("cleanup");
  const operation = useConfirmedOperation();
  const retained = query.data?.previous;
  const pending = query.data?.pending;
  const incompleteCurrent = query.data?.current?.recoveryRequired ? query.data.current : undefined;
  const items = [retained, pending, incompleteCurrent].filter((item) => item !== undefined);

  const submit = async () => {
    if (!selected) return;
    try {
      await operation.submit({
        action:
          mode === "recover" ? "recover_application_generation" : "cleanup_application_generation",
        targetKind: "application",
        targetId: applicationId,
        label:
          mode === "recover" ? t("projects.generationsRecover") : t("projects.generationsCleanup"),
        create: async (requestKey) =>
          operationSchema.parse(
            await fetchJson(`deployments/${applicationId}/generations/${mode}`, {
              method: "POST",
              requestKey,
              body: { generationId: selected },
            }),
          ),
      });
      setSelected(undefined);
      void query.refetch();
    } catch {
      /* 统一操作反馈保留失败与重试信息。 */
    }
  };

  return (
    <section className="iquji-settings-section" aria-label={t("projects.generationsTitle")}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-label-with-help">
            <span>{t("projects.generationsTitle")}</span>
            <FieldHelp
              label={t("projects.generationsTitle")}
              help={t("projects.generationsDesc")}
            />
          </h2>
        </div>
      </header>
      <div data-ops-guide-action="application_generations">
        {query.error ? (
          <div className="ops-overview-banner-gap">
            <IqujiDiagnosticBanner
              tone="danger"
              title={t("projects.generationsLoadFailed")}
              description={errorMessage(query.error)}
            />
          </div>
        ) : null}
        {query.isPending ? (
          <SectionSkeleton label={t("common.loading")} rows={1} columns={2} />
        ) : query.data ? (
          <div className="iquji-settings-section__rows ops-overview-rows">
            <div className="iquji-settings-row">
              <div className="iquji-settings-row__copy">
                <span className="iquji-settings-row__label">
                  {t("projects.generationsCurrent")}
                </span>
              </div>
              <div className="iquji-settings-row__control ops-overview-row__value">
                {query.data?.current?.id ? (
                  <RecordSnippet
                    value={query.data.current.id}
                    label={t("projects.generationsCurrent")}
                    truncateLength={24}
                  />
                ) : (
                  <span className="ops-muted">{t("projects.generationsNone")}</span>
                )}
              </div>
            </div>
            {items.map((item) => (
              <div className="iquji-settings-row" key={item.id}>
                <div className="iquji-settings-row__copy">
                  <div className="ops-overview-inline-meta">
                    <span className="iquji-settings-row__label">{item.id}</span>
                    <IqujiBadge tone={item.phase === "retained" ? "neutral" : "warning"}>
                      {item.phase === "retained"
                        ? t("projects.generationsRetained")
                        : t("projects.generationsPending")}
                    </IqujiBadge>
                  </div>
                  {item.phase === "switching" ? (
                    <span className="iquji-settings-row__description">
                      {t("projects.generationsSwitchingWarning")}
                    </span>
                  ) : null}
                </div>
                <div className="iquji-settings-row__control">
                  {item !== incompleteCurrent ? (
                    <IqujiButton
                      compact
                      data-ops-guide-action="application_generation_cleanup"
                      disabled={item.phase === "switching" || operation.isPending}
                      variant="secondary"
                      onClick={() => {
                        operation.reset();
                        setMode("cleanup");
                        setSelected(item.id);
                      }}
                    >
                      {t("projects.generationsCleanup")}
                    </IqujiButton>
                  ) : null}
                  {(item === pending || item === incompleteCurrent) && (
                    <IqujiButton
                      compact
                      data-ops-guide-action="application_generation_recover"
                      disabled={operation.isPending}
                      variant="secondary"
                      onClick={() => {
                        operation.reset();
                        setMode("recover");
                        setSelected(item.id);
                      }}
                    >
                      {t("projects.generationsRecover")}
                    </IqujiButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <IqujiConfirmDialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
        title={
          mode === "recover"
            ? t("projects.generationsRecoverTitle")
            : t("projects.generationsCleanupTitle")
        }
        description={
          mode === "recover"
            ? t("projects.generationsRecoverDesc")
            : t("projects.generationsCleanupDesc")
        }
        closeLabel={t("projects.generationsCloseConfirm")}
        cancelLabel={t("common.cancel")}
        confirmLabel={
          mode === "recover"
            ? t("projects.generationsConfirmRecover")
            : t("projects.generationsConfirmCleanup")
        }
        confirmLoading={operation.isPending}
        onConfirm={() => void submit()}
      />
    </section>
  );
}
