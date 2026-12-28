import {
  IqujiAlert,
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { OperationRun, Server } from "@/contracts/types";
import { fetchProjects } from "@/features/projects/api";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { ExpandableFormDialog } from "@/shared/ui/expandable-form-dialog";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  type DeploymentCandidate,
  DeploymentCandidateRow,
  DeploymentServiceSummary,
  deploymentDisplayName,
} from "./DeploymentCandidateRow";
import {
  type DeploymentInventory,
  type DeploymentOwnership,
  deploymentInventory,
  unmanagedDeployments,
} from "./deployment-inventory";
import "./deployment-discovery.css";

const newProject = "__create";
type AdoptionRequest = {
  applicationId: string;
  previewId: string;
  projectId: string;
  projectName: string;
  applicationName: string;
  revision: string;
};

export function ServerDeploymentDiscovery({
  pluginId,
  server,
  canAdopt,
  ownership,
  selectedId,
  onChanged,
  onClose,
}: {
  pluginId: string;
  server: Server;
  canAdopt: boolean;
  ownership: DeploymentOwnership | undefined;
  selectedId?: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const navigate = useNavigate();
  const url = `servers/${encodeURIComponent(server.id)}/deployments`;
  const inventory = deploymentInventory(server);
  const [adopt, setAdopt] = useState<DeploymentCandidate>();
  const [submitted, setSubmitted] = useState<AdoptionRequest>();
  const query = useQuery({ ...inventory, refetchInterval: 8000 });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    enabled: Boolean(canAdopt && adopt && !adopt.projectId && !submitted),
  });
  const refresh = useMutation({
    mutationFn: () => fetchJson<DeploymentInventory>(`${url}/refresh`, { method: "POST" }),
    onSuccess: (report) => {
      client.setQueryData(inventory.queryKey, report);
    },
  });
  const [previewId, setPreviewId] = useState("");
  const [project, setProject] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [projectName, setProjectName] = useState("");
  const operation = useConfirmedOperation();
  const projectList = projects.data?.items ?? [];
  const projectChoice =
    project ??
    (projectList.length === 1 ? projectList[0].id : projectList.length ? null : newProject);
  const selected = projectList.find((p) => p.id === projectChoice);
  const title =
    adopt?.projectName || (projectChoice === newProject ? projectName.trim() : selected?.name);
  const prepare = (candidate: DeploymentCandidate) => {
    if (operation.isPending || operation.operationId) return;
    operation.reset();
    setSubmitted(undefined);
    setPreviewId(query.data?.previewId ?? "");
    setAdopt(candidate);
    setProject(null);
    setProjectName("");
    setName(candidate.applicationName || "");
  };
  const stale =
    !server.sshHostFingerprint ||
    !previewId ||
    query.isError ||
    previewId !== query.data?.previewId ||
    query.data?.status !== "complete" ||
    !query.data.applications.some(
      (item) =>
        item.applicationId === adopt?.applicationId &&
        item.revision === adopt?.revision &&
        item.importState === adopt?.importState,
    );
  const disabled =
    !canAdopt ||
    operation.isPending ||
    (stale && !operation.operationId) ||
    (!submitted && (!name.trim() || !title || (!adopt?.projectId && !projects.isSuccess)));
  const back = async () => {
    if (operation.operationId) await operation.cancelPending();
    operation.reset();
    setSubmitted(undefined);
    setAdopt(undefined);
  };
  const submit = async () => {
    if (disabled || !adopt) return;
    // 创建响应丢失时，重试沿用原请求键及完整归属，避免重新分配项目 ID。
    const body = submitted ?? {
      applicationId: adopt.applicationId,
      previewId,
      projectId: adopt.projectId || selected?.id || `project_${crypto.randomUUID()}`,
      projectName: title ?? "",
      applicationName: name.trim(),
      revision: adopt.revision,
    };
    setSubmitted(body);
    await operation.submit({
      action: "adopt_server_deployment",
      targetKind: "server",
      targetId: server.id,
      label: t("servers.discoveryAdopt"),
      create: (requestKey) =>
        fetchJson<OperationRun>(`${url}/adopt`, {
          method: "POST",
          requestKey,
          body,
        }),
    });
    setSubmitted(undefined);
    setAdopt(undefined);
    onChanged();
  };
  const report =
    server.sshHostFingerprint && !query.isError && !refresh.isError ? query.data : undefined;
  const candidates = unmanagedDeployments(report?.applications ?? [], ownership);
  const selectedCandidate = candidates.find((item) => item.applicationId === selectedId);
  const ordered = selectedCandidate
    ? [selectedCandidate, ...candidates.filter((item) => item !== selectedCandidate)]
    : candidates;
  const [countBefore, countAfter] = t("servers.discoveryAppsCount", { count: "{count}" }).split(
    "{count}",
  );
  return (
    <ExpandableFormDialog
      className="ops-deployment-dialog"
      width={adopt ? "520px" : "min(92vw, 720px)"}
      open
      onOpenChange={(open) => {
        if (!open && !operation.isPending && !operation.operationId) onClose();
      }}
      title={
        <span className="ops-deployment-dialog__title">
          {t(adopt ? "servers.discoveryAdopt" : "servers.discovery")}
          <span>{server.name}</span>
        </span>
      }
      actions={
        adopt ? (
          <>
            <IqujiButton
              variant="secondary"
              disabled={operation.isPending}
              onClick={() => void back().catch(() => undefined)}
              iconStart={<IqujiIcon decorative name="arrow-left" size={14} />}
            >
              {t(operation.operationId ? "operations.cancel" : "servers.discoveryBack")}
            </IqujiButton>
            <IqujiButton disabled={disabled} type="submit" form="ops-adopt-deployment">
              {t(submitted ? "servers.retrySubmit" : "servers.discoveryConfirm")}
            </IqujiButton>
          </>
        ) : undefined
      }
    >
      {!adopt ? (
        <div
          className="ops-deployment-discovery"
          data-ops-guide-action="server_deployments"
          data-ops-guide-form="server.deployments"
          data-ops-guide-server={server.id}
          aria-busy={query.isLoading || !ownership}
        >
          <div className="ops-deployment-toolbar">
            {report?.status === "complete" && ownership ? (
              <span className="ops-deployment-toolbar__count">
                {countBefore}
                <b>{candidates.length}</b>
                {countAfter}
              </span>
            ) : null}
            <IqujiButton
              compact
              variant="ghost"
              iconStart={<IqujiIcon decorative name="refresh" size={14} />}
              data-ops-guide-action="server_deployments_refresh"
              data-ops-guide-server={server.id}
              disabled={!server.sshHostFingerprint || refresh.isPending}
              onClick={() => refresh.mutate()}
            >
              {t("servers.discoveryRefresh")}
            </IqujiButton>
          </div>
          <div className="ops-deployment-feedback">
            <ActionGuideCard form="server.deployments" />
            {!canAdopt && <p>{t("servers.discoveryPermission")}</p>}
            {!ownership && <p role="status">{t("servers.discoveryLocalLoading")}</p>}
            {query.isLoading && <p role="status">{t("servers.discoveryLoading")}</p>}
            {(!server.sshHostFingerprint || report?.status === "unscanned") && (
              <p>
                {t(
                  server.sshHostFingerprint
                    ? "servers.discoveryUnscanned"
                    : "servers.discoveryTrust",
                )}
              </p>
            )}
            {report?.status === "manager_required" && (
              <IqujiAlert tone="warning" title={t("servers.discoveryManager")}>
                {report.localServices?.map((s) => (
                  <DeploymentServiceSummary key={s.serviceId} service={s} />
                ))}
              </IqujiAlert>
            )}
            {report?.status === "swarm_inactive" && <p>{t("servers.discoverySwarmInactive")}</p>}
            {(refresh.error || query.error || report?.errorCode) && (
              <IqujiAlert
                tone="danger"
                title={errorMessage(
                  refresh.error || query.error || new Error(report?.errorCode),
                  t,
                )}
              />
            )}
            {report?.status === "complete" && ownership && !candidates.length && (
              <p>{t("servers.discoveryEmpty")}</p>
            )}
          </div>
          {report && ordered.length > 0 && (
            <ul className="ops-deployment-list">
              {ordered.map((candidate) => (
                <DeploymentCandidateRow
                  key={candidate.applicationId}
                  candidate={candidate}
                  expanded={candidate === selectedCandidate}
                  canAdopt={
                    canAdopt &&
                    report.status === "complete" &&
                    !refresh.isPending &&
                    Boolean(report.previewId)
                  }
                  onAdopt={() => prepare(candidate)}
                  onConfigure={() => {
                    onClose();
                    void navigate({
                      to: "/plugins",
                      search: {
                        pluginId,
                        projectId: candidate.projectId,
                        applicationId: candidate.parentApplicationId || candidate.applicationId,
                        deploymentId: candidate.applicationId,
                      },
                    });
                  }}
                />
              ))}
            </ul>
          )}
        </div>
      ) : (
        <form
          className="ops-deployment-form"
          id="ops-adopt-deployment"
          onSubmit={(event) => {
            event.preventDefault();
            void submit().catch(() => undefined);
          }}
        >
          <div className="ops-deployment-form__target">
            <span className="ops-deployment-form__icon">
              <IqujiIcon decorative name="network" size={16} />
            </span>
            <div>
              <strong>{deploymentDisplayName(adopt, t)}</strong>
              {adopt.projectName && <span>{adopt.projectName}</span>}
            </div>
          </div>
          {stale && !operation.operationId && (
            <IqujiAlert tone="warning" title={t("servers.discoveryStale")} />
          )}
          {!adopt.projectId && !submitted && projects.isPending && (
            <p role="status">{t("projects.loading")}</p>
          )}
          {!adopt.projectId && !submitted && projects.isError && (
            <>
              <RequestErrorNotice
                title={t("projects.loadError")}
                message={errorMessage(projects.error, t)}
              />
              <IqujiButton variant="secondary" compact onClick={() => void projects.refetch()}>
                {t("common.retry")}
              </IqujiButton>
            </>
          )}
          {adopt.projectId || submitted ? (
            <dl className="ops-deployment-form__ownership">
              <div>
                <dt>{t("servers.discoveryProject")}</dt>
                <dd>{submitted?.projectName || adopt.projectName || "—"}</dd>
              </div>
              <div>
                <dt>{t("servers.discoveryApplication")}</dt>
                <dd>{submitted?.applicationName || name}</dd>
              </div>
              <div>
                <dt>{t("servers.discoveryDeploymentEnvironment")}</dt>
                <dd>{adopt.deploymentName || "—"}</dd>
              </div>
            </dl>
          ) : (
            projects.isSuccess && (
              <IqujiField label={t("servers.discoveryProject")}>
                <IqujiSelect
                  value={projectChoice}
                  placeholder={t("projects.selectProjectPrompt")}
                  onValueChange={setProject}
                  options={[
                    ...projectList.map((p) => ({ value: p.id, label: p.name })),
                    { value: newProject, label: t("servers.discoveryNewProject") },
                  ]}
                />
              </IqujiField>
            )
          )}
          {!adopt.projectId && !submitted && projects.isSuccess && projectChoice === newProject && (
            <IqujiField label={t("servers.discoveryProjectName")}>
              <IqujiInput value={projectName} onChange={(e) => setProjectName(e.target.value)} />
            </IqujiField>
          )}
          {!adopt.projectId && !submitted && (
            <IqujiField label={t("servers.discoveryAppName")}>
              <IqujiInput value={name} onChange={(e) => setName(e.target.value)} />
            </IqujiField>
          )}
          <p className="ops-deployment-form__notice">
            <IqujiIcon decorative name="circle-alert" size={14} />
            <span>
              {t(adopt.projectId ? "servers.discoveryLocalEffect" : "servers.discoveryAdoptEffect")}
            </span>
          </p>
        </form>
      )}
    </ExpandableFormDialog>
  );
}
