import {
  IqujiAlert,
  IqujiButton,
  IqujiField,
  IqujiInput,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { OperationRun, Server } from "@/contracts/types";
import { fetchProjects } from "@/features/projects/api";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  type DeploymentCandidate,
  DeploymentCandidateRow,
  deploymentDisplayName,
} from "./DeploymentCandidateRow";
import "./deployment-discovery.css";

type Report = {
  localServices?: { serviceId: string; serviceName: string; image: string; status: string }[];
  status: string;
  checkedAt?: string;
  applications: DeploymentCandidate[];
  errorCode?: string;
};
const newProject = "__create";

export function ServerDeploymentDiscovery({
  server,
  onChanged,
  onClose,
}: {
  server: Server;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const navigate = useNavigate();
  const url = `servers/${encodeURIComponent(server.id)}/deployments`;
  const queryKey = ["server-deployments", server.id];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchJson<Report>(url),
    enabled: Boolean(server.sshHostFingerprint),
    refetchInterval: 8000,
  });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    enabled: Boolean(server.sshHostFingerprint),
  });
  const refresh = useMutation({
    mutationFn: () => fetchJson<Report>(`${url}/refresh`, { method: "POST" }),
    onSuccess: (report) => {
      client.setQueryData(queryKey, report);
      onChanged();
      void client.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  const [adopt, setAdopt] = useState<DeploymentCandidate>();
  const [project, setProject] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [projectName, setProjectName] = useState("");
  const operation = useConfirmedOperation();
  const projectList = projects.data?.items ?? [];
  const projectChoice =
    project ??
    (projectList.length === 1 ? projectList[0].id : projectList.length ? null : newProject);
  const selected = projectList.find((p) => p.id === projectChoice);
  const title = projectChoice === newProject ? projectName.trim() : selected?.name;
  const prepare = (candidate: DeploymentCandidate) => {
    operation.reset();
    setAdopt(candidate);
    setProject(null);
    setProjectName("");
    setName(candidate.applicationName || "");
  };
  const submit = async () => {
    if (!adopt || !name.trim() || !projects.isSuccess || !title) return;
    const newId = selected?.id || `project_${crypto.randomUUID()}`;
    await operation.submit({
      action: "adopt_server_deployment",
      targetKind: "server",
      targetId: server.id,
      label: t("servers.discoveryAdopt"),
      create: (requestKey) =>
        fetchJson<OperationRun>(`${url}/adopt`, {
          method: "POST",
          requestKey,
          body: {
            applicationId: adopt.applicationId,
            projectId: newId,
            projectName: title,
            applicationName: name.trim(),
            revision: adopt.revision,
          },
        }),
    });
    setAdopt(undefined);
    onChanged();
  };
  const report = query.data;
  return (
    <InspectorDrawer
      open
      onClose={onClose}
      title={t(adopt ? "servers.discoveryAdopt" : "servers.discovery")}
      description={server.name}
      size="md"
      footer={
        adopt ? (
          <>
            <IqujiButton
              variant="secondary"
              disabled={operation.isPending}
              onClick={() => setAdopt(undefined)}
              iconStart={<IqujiIcon decorative name="arrow-left" size={14} />}
            >
              {t("servers.discoveryBack")}
            </IqujiButton>
            <IqujiButton
              disabled={operation.isPending || !projects.isSuccess || !name.trim() || !title}
              type="submit"
              form="ops-adopt-deployment"
            >
              {t("servers.discoveryConfirm")}
            </IqujiButton>
          </>
        ) : undefined
      }
    >
      {!adopt ? (
        <div
          className="ops-stack"
          data-ops-guide-action="server_deployments"
          data-ops-guide-form="server.deployments"
          data-ops-guide-server={server.id}
          aria-busy={query.isLoading}
        >
          <ActionGuideCard form="server.deployments" />
          <div className="ops-deployment-toolbar">
            {report?.status === "complete" ? (
              <strong>
                {t("servers.discoveryAppsCount", { count: report.applications?.length ?? 0 })}
              </strong>
            ) : null}
            <IqujiButton
              compact
              variant="secondary"
              iconStart={<IqujiIcon decorative name="refresh" size={14} />}
              data-ops-guide-action="server_deployments_refresh"
              data-ops-guide-server={server.id}
              disabled={!server.sshHostFingerprint || refresh.isPending}
              onClick={() => refresh.mutate()}
            >
              {t("servers.discoveryRefresh")}
            </IqujiButton>
          </div>
          {query.isLoading && <p role="status">{t("servers.discoveryLoading")}</p>}
          {(!server.sshHostFingerprint || report?.status === "unscanned") && (
            <p>
              {t(
                server.sshHostFingerprint ? "servers.discoveryUnscanned" : "servers.discoveryTrust",
              )}
            </p>
          )}
          {report?.status === "manager_required" && (
            <IqujiAlert tone="warning" title={t("servers.discoveryManager")}>
              {report.localServices?.map((s) => (
                <div key={s.serviceId}>
                  {s.serviceName} · {s.image} · {s.status}
                </div>
              ))}
            </IqujiAlert>
          )}
          {report?.status === "swarm_inactive" && <p>{t("servers.discoverySwarmInactive")}</p>}
          {(refresh.error || query.error || report?.errorCode) && (
            <IqujiAlert
              tone="danger"
              title={errorMessage(refresh.error || query.error || new Error(report?.errorCode), t)}
            />
          )}
          {report?.status === "complete" && !report.applications?.length && (
            <p>{t("servers.discoveryEmpty")}</p>
          )}
          {Boolean(report?.applications?.length) && (
            <ul className="ops-deployment-list">
              {report?.applications.map((candidate) => (
                <DeploymentCandidateRow
                  key={candidate.applicationId}
                  candidate={candidate}
                  onAdopt={() => prepare(candidate)}
                  onConfigure={() => {
                    onClose();
                    void navigate({
                      to: "/projects",
                      search: {
                        projectId: candidate.projectId,
                        applicationId: candidate.applicationId,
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
            <IqujiIcon decorative name="boxes" size={17} />
            <strong>{deploymentDisplayName(adopt, t)}</strong>
          </div>
          {projects.isPending && <p role="status">{t("projects.loading")}</p>}
          {projects.isError && (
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
          {projects.isSuccess && (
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
          )}
          {projects.isSuccess && projectChoice === newProject && (
            <IqujiField label={t("servers.discoveryProjectName")}>
              <IqujiInput value={projectName} onChange={(e) => setProjectName(e.target.value)} />
            </IqujiField>
          )}
          <IqujiField label={t("servers.discoveryAppName")}>
            <IqujiInput value={name} onChange={(e) => setName(e.target.value)} />
          </IqujiField>
          <p>{t("servers.discoveryAdoptEffect")}</p>
        </form>
      )}
    </InspectorDrawer>
  );
}
