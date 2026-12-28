import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiLoadingState,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { ApplicationSourceConfig } from "@/contracts/types";
import { errorMessage, operationErrorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OperationActivityDot } from "@/shared/operations/activity";
import { useOperationTracker } from "@/shared/operations/operation-tracker";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { useOpenOperationLog } from "@/shared/ui/operation-log-drawer";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationError } from "@/shared/ui/use-operation-feedback";
import { ApplicationBuildArtifacts } from "./ApplicationBuildArtifacts";
import { BuildArtifactDrawer, type BuildArtifactSelection } from "./BuildArtifactDrawer";
import {
  type ApplicationBuild,
  cancelApplicationBuild,
  fetchApplicationBuilds,
  requestApplicationBuild,
  safeBuildURL,
} from "./build-api";
import { stateLabel, stateTone } from "./model";
import "./ApplicationSourceSection.css";
import "./ApplicationBuildSection.css";

const finished = new Set(["succeeded", "failed", "cancelled"]);

const buildPhases = new Set([
  "pending",
  "queued",
  "triggered",
  "executing",
  "verifying",
  "succeeded",
  "failed",
  "cancelled",
]);

function buildState(run: ApplicationBuild, t: (key: string) => string) {
  const status = run.status;
  const container = run.provider && run.provider !== "git";
  let phase = "projects.buildPhaseProcessing";
  if (container && (status === "running" || status === "executing")) {
    phase = "projects.containerPhaseDeploying";
  } else if (buildPhases.has(status)) {
    phase = `projects.buildPhase${status.charAt(0).toUpperCase() + status.slice(1)}`;
  }
  return { phase: t(phase), description: t(`${phase}Desc`) };
}

function technicalErrorCode(value?: string) {
  const code = value?.trim().split(":", 1)[0];
  return code && /^[A-Z][A-Z0-9_]+$/.test(code) ? code : undefined;
}

export function ApplicationBuildSection({
  provider = "git",
  applicationId,
  dirty,
  configured,
  checking = false,
  visible,
  plan,
  editPlan,
  gatewayAction,
  children,
  missing,
  onChanged,
}: {
  provider?: ApplicationSourceConfig["provider"] | "package";
  applicationId: string;
  dirty: boolean;
  configured: boolean;
  checking?: boolean;
  visible: boolean;
  plan?: ReactNode;
  editPlan?: ReactNode;
  gatewayAction?: ReactNode;
  children?: ReactNode;
  missing?: string;
  onChanged: () => void;
}) {
  const { t, locale } = useI18n();
  const containerSource = provider !== "git";
  const action = containerSource ? "deploy_application" : "request_jenkins_release";
  const historyLabel = t(containerSource ? "projects.releaseRecords" : "projects.buildRecords");
  const submitLabel = t(containerSource ? "projects.deployApplication" : "projects.buildAndDeploy");
  const sectionTitle = t("projects.buildSectionTitle");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [cancel, setCancel] = useState<ApplicationBuild | null>(null);
  const [artifact, setArtifact] = useState<BuildArtifactSelection | null>(null);
  const operation = useConfirmedOperation();
  const openLog = useOpenOperationLog();
  const track = useOperationTracker();
  const builds = useQuery({
    queryKey: ["application-builds", applicationId],
    queryFn: () => fetchApplicationBuilds(applicationId),
    enabled: visible,
    refetchInterval: (query) =>
      visible && (historyOpen || query.state.data?.items.some((item) => !finished.has(item.status)))
        ? 5000
        : false,
  });
  const active = builds.data?.items.find((item) => !finished.has(item.status));
  const cancellation = useMutation({
    mutationFn: (run: ApplicationBuild) => cancelApplicationBuild(run.operationRunId),
    onSuccess: (run) => {
      track(run, t("projects.cancelThisRelease"));
      setCancel(null);
      void builds.refetch();
    },
  });
  useOperationError(cancellation.error, t("projects.cancelBuildFailed"));
  const retry = !!operation.operationId;
  const ready =
    !dirty && !active && !checking && configured && !builds.isLoading && !builds.isError;
  const submit = async () => {
    if (!retry && !ready) return;
    try {
      await operation.submit({
        action,
        targetKind: "application",
        targetId: applicationId,
        label: submitLabel,
        create: (requestKey) => requestApplicationBuild(applicationId, requestKey),
      });
      setConfirm(false);
      void builds.refetch();
      onChanged();
    } catch {
      /* 统一操作反馈保留原操作 ID，允许重试确认。 */
    }
  };
  const openHistory = () => {
    setHistoryOpen(true);
    void builds.refetch();
  };
  const buildCount = builds.data?.items.length ?? 0;
  const incomplete = !dirty && !active && !checking && !configured;
  const releaseLabel = retry
    ? t("projects.retryBuildConfirm")
    : ready
      ? `${t("projects.readyToBuildTitle")} · ${submitLabel}`
      : submitLabel;
  return (
    <section
      className="ops-build-section"
      aria-label={sectionTitle}
      aria-description={t("projects.buildSectionDesc")}
    >
      <header className="ops-build-section__header">
        {plan}
        <div className="ops-build-section__actions">
          {editPlan}
          <span className="ops-build-section__history">
            <IqujiIconButton
              label={buildCount ? `${historyLabel} (${buildCount})` : historyLabel}
              icon={<IqujiIcon decorative name="clock" size={14} strokeWidth={1.75} />}
              onClick={openHistory}
            />
            {buildCount > 0 && (
              <span className="ops-build-section__count" aria-hidden="true">
                {buildCount}
              </span>
            )}
            <span className="ops-build-section__activity">
              <OperationActivityDot
                scopes={[
                  { applicationId, action: "deploy_application" },
                  { applicationId, action: "request_jenkins_release" },
                ]}
                interactive={false}
              />
            </span>
          </span>
          {children}
          <IqujiIconButton
            label={releaseLabel}
            icon={
              <IqujiIcon
                decorative
                name={retry ? "rotate-ccw" : "arrow-up"}
                size={14}
                strokeWidth={1.9}
              />
            }
            variant="primary"
            loading={operation.isPending}
            disabled={!retry && !ready}
            data-ops-guide-action="application_release"
            onClick={() => setConfirm(true)}
          />
          {gatewayAction}
        </div>
      </header>
      {(dirty || active || incomplete || builds.isError || retry) && (
        <div className="ops-build-section__status" role="status">
          {dirty && <span>{t("projects.saveFirstTitle")}</span>}
          {active && (
            <>
              <span>
                {t("deploymentConfig.activeRelease")} · {buildState(active, t).phase}
              </span>
              <IqujiBadge tone={stateTone(active.status)}>
                {stateLabel(active.status, t)}
              </IqujiBadge>
            </>
          )}
          {incomplete && <span>{missing ?? t("projects.incompleteConfigTitle")}</span>}
          {builds.isError && <span>{t("projects.readRecordsFailed")}</span>}
          {retry && <span>{releaseLabel}</span>}
        </div>
      )}
      <InspectorDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={historyLabel}
        size="lg"
        headerToolbar={
          <div className="ops-build-history__toolbar">
            <div className="ops-build-history__counter">
              <span className="ops-muted ops-text-caption">
                {t("projects.buildCountLabel", { count: builds.data?.items.length ?? 0 })}
              </span>
            </div>
            <IqujiButton
              compact
              variant="ghost"
              iconStart={<IqujiIcon decorative name="refresh" />}
              loading={builds.isFetching}
              onClick={() => void builds.refetch()}
            >
              {t("projects.refreshRecords")}
            </IqujiButton>
          </div>
        }
      >
        {builds.isLoading ? <IqujiLoadingState label={t("projects.readingRecords")} /> : null}
        {builds.error ? (
          <RequestErrorNotice
            title={t("projects.readRecordsFailed")}
            message={errorMessage(builds.error, t)}
          />
        ) : null}
        {builds.data?.items.length === 0 ? (
          <div className="ops-build-empty">
            <div className="ops-build-empty__icon">
              <IqujiIcon decorative name="boxes" size={32} />
            </div>
            <h4 className="ops-build-empty__title">
              {containerSource ? t("projects.noReleaseRecords") : t("projects.noBuildRecords")}
            </h4>
            <p className="ops-build-empty__desc">
              {t("projects.firstDeployPrompt", { action: submitLabel })}
            </p>
          </div>
        ) : null}
        <div className="ops-build-stream">
          {builds.data?.items.map((run) => {
            const state = buildState(run, t);
            const result = run.errorCode ?? run.summary;
            const code = technicalErrorCode(result);
            const isFinished = finished.has(run.status);
            const artifacts = (
              [
                [t("projects.buildDetail"), run.runUrl, "summary"],
                [t("projects.stageDetail"), run.stageUrl, "stage"],
                [t("projects.jenkinsLog"), run.consoleUrl, "console"],
              ] as const
            ).flatMap(([label, url, kind]) => {
              const href = safeBuildURL(url);
              return href ? [{ label, url: href, kind, operationId: run.operationRunId }] : [];
            });
            const consoleArtifact = artifacts.find((item) => item.kind === "console");
            const secondaryArtifacts = artifacts.filter((item) => item.kind !== "console");

            let statusIcon: IqujiIconName = "clock";
            if (run.status === "succeeded") {
              statusIcon = "check";
            } else if (run.status === "failed") {
              statusIcon = "circle-alert";
            } else if (run.status === "cancelled") {
              statusIcon = "minus";
            } else {
              statusIcon = "loader";
            }

            const resultMsg = result?.trim()
              ? operationErrorMessage(result, undefined, t)
              : state.description;

            return (
              <article className="ops-build-card" key={run.id} data-status={run.status}>
                <div className="ops-build-card__head">
                  <div className="ops-build-card__icon-wrap" data-status={run.status}>
                    <IqujiIcon decorative name={statusIcon} size={18} />
                  </div>
                  <div className="ops-build-card__title-col">
                    <div className="ops-build-card__title-row">
                      <strong className="ops-build-card__title">{state.phase}</strong>
                      <div className="ops-build-card__title-actions">
                        <IqujiBadge tone={stateTone(run.status)}>
                          {stateLabel(run.status, t)}
                        </IqujiBadge>
                        {run.operationRunId ? (
                          <IqujiButton
                            compact
                            variant="secondary"
                            className="ops-build-card__log-button"
                            iconStart={<IqujiIcon decorative name="terminal" size={13} />}
                            onClick={() => {
                              if (consoleArtifact) {
                                setArtifact(consoleArtifact);
                              } else {
                                openLog(run.operationRunId);
                              }
                            }}
                          >
                            {consoleArtifact ? t("projects.jenkinsLog") : t("operations.logs")}
                            <OperationActivityDot operationId={run.operationRunId} />
                          </IqujiButton>
                        ) : null}
                      </div>
                    </div>
                    <div className="ops-build-card__sub-row">
                      <IqujiIcon decorative name="clock" size={12} />
                      <span className="ops-build-card__time">
                        {new Date(run.createdAt).toLocaleString(locale)}
                      </span>
                    </div>
                  </div>
                </div>

                {resultMsg ? (
                  <div className="ops-build-card__callout" data-status={run.status}>
                    <p className="ops-build-card__result">{resultMsg}</p>
                    {run.status === "failed" && code ? (
                      <div className="ops-build-card__code-wrap">
                        <code className="ops-build-card__code">{code}</code>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="ops-build-card__meta-grid">
                  {run.pullMirrors?.map((mirror) => (
                    <div className="ops-build-card__meta-item" key={mirror.serverId}>
                      <span className="ops-build-card__meta-label">
                        {t("projects.pullMirror")} · {t(`projects.mirrorRole.${mirror.role}`)}
                      </span>
                      <div className="ops-build-card__meta-value">
                        <RecordSnippet
                          inline
                          value={mirror.serverId}
                          label={t("projects.artifactNode")}
                        />
                        <span>{t(`projects.mirrorOrigin.${mirror.origin}`)}</span>
                        {mirror.addresses.length
                          ? mirror.addresses.map((address) => (
                              <RecordSnippet
                                inline
                                key={address}
                                value={address}
                                label={t("projects.pullMirror")}
                              />
                            ))
                          : t(mirror.probed ? "projects.mirrorDefault" : "projects.mirrorUnprobed")}
                      </div>
                    </div>
                  ))}
                  {(run.commitSha || run.consoleUrl) && (
                    <div className="ops-build-card__meta-item">
                      <span className="ops-build-card__meta-label">
                        <IqujiIcon decorative name="code" size={13} />
                        {t("projects.sourceCommit")}
                      </span>
                      <div className="ops-build-card__meta-value">
                        <RecordSnippet
                          value={run.commitSha}
                          label={t("projects.sourceCommit")}
                          truncateLength={12}
                        />
                      </div>
                    </div>
                  )}
                  {!run.artifacts?.length && run.imageDigest && (
                    <div className="ops-build-card__meta-item">
                      <span className="ops-build-card__meta-label">
                        <IqujiIcon decorative name="container" size={13} />
                        {t("projects.imageDigest")}
                      </span>
                      <div className="ops-build-card__meta-value">
                        <RecordSnippet
                          value={run.imageDigest}
                          label={t("projects.imageDigest")}
                          truncateLength={16}
                        />
                      </div>
                    </div>
                  )}

                  <div className="ops-build-card__meta-item">
                    <span className="ops-build-card__meta-label">
                      <IqujiIcon decorative name="clipboard" size={13} />
                      {t("projects.releaseNumber")}
                    </span>
                    <div className="ops-build-card__meta-value">
                      <RecordSnippet
                        value={run.operationRunId}
                        label={t("projects.releaseNumber")}
                        truncateLength={24}
                      />
                    </div>
                  </div>
                </div>

                <ApplicationBuildArtifacts artifacts={run.artifacts} />
                {run.operationRunId && (secondaryArtifacts.length > 0 || !isFinished) ? (
                  <div className="ops-build-card__actions">
                    <div className="ops-build-card__action-group">
                      {secondaryArtifacts.map((item) => (
                        <IqujiButton
                          key={item.kind}
                          compact
                          variant="secondary"
                          iconStart={<IqujiIcon decorative name="file-search" size={12} />}
                          onClick={() => setArtifact(item)}
                        >
                          {item.label}
                        </IqujiButton>
                      ))}
                    </div>
                    {!isFinished ? (
                      <IqujiButton
                        compact
                        variant="danger"
                        disabled={cancellation.isPending}
                        iconStart={<IqujiIcon decorative name="close" size={12} />}
                        onClick={() => setCancel(run)}
                      >
                        {t("projects.cancelThisRelease")}
                      </IqujiButton>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </InspectorDrawer>
      <IqujiConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        closeLabel={t("projects.closeBuildConfirm")}
        title={
          containerSource ? t("projects.confirmReleaseTitle") : t("projects.confirmBuildTitle")
        }
        description={t("projects.confirmBuildDesc")}
        cancelLabel={t("common.cancel")}
        confirmLabel={operation.operationId ? t("common.retry") : submitLabel}
        confirmLoading={operation.isPending}
        onConfirm={() => void submit()}
        additionalActions={
          operation.operationId ? (
            <IqujiButton
              compact
              variant="secondary"
              onClick={() =>
                void operation
                  .cancelPending()
                  .then(() => setConfirm(false))
                  .catch(() => {})
              }
            >
              {t("projects.cancelOldOperation")}
            </IqujiButton>
          ) : undefined
        }
      />
      <IqujiConfirmDialog
        open={cancel !== null}
        onOpenChange={(open) => {
          if (!open) setCancel(null);
        }}
        closeLabel={t("projects.closeCancelBuildConfirm")}
        title={t("projects.confirmCancelBuildTitle")}
        description={t("projects.confirmCancelBuildDesc")}
        cancelLabel={t("common.back")}
        confirmLabel={t("projects.cancelBuild")}
        confirmLoading={cancellation.isPending}
        onConfirm={() => {
          if (cancel) cancellation.mutate(cancel);
        }}
      />
      {artifact ? (
        <BuildArtifactDrawer artifact={artifact} onClose={() => setArtifact(null)} />
      ) : null}
    </section>
  );
}
