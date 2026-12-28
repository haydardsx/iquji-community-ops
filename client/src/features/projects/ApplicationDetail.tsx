import {
  IqujiBadge,
  IqujiButton,
  IqujiIconButton,
  IqujiTabs,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Application, ProjectWorkspace } from "@/contracts/types";
import { deleteDeployment } from "@/features/deployments/api";
import {
  DeploymentConfiguration,
  releaseIssue,
} from "@/features/deployments/DeploymentConfiguration";
import { DeploymentDialog } from "@/features/deployments/DeploymentDialog";
import { DeploymentSetupCard } from "@/features/deployments/DeploymentSetupCard";
import { clearDeploymentDraft, useDeploymentDraft } from "@/features/deployments/deployment-draft";
import { verifiedGatewayTargets } from "@/features/deployments/gateway-prefill";
import { fetchSecretAssets, SECRET_ASSETS_QUERY_KEY } from "@/features/secrets/api";
import { useAutomationOpener, useAutomationScope } from "@/shared/desktop/automation-controls";
import { useWorkspaceUnloadGuard } from "@/shared/desktop/workspace-interactions";
import { useI18n } from "@/shared/i18n";
import { noteGuideFormOpen } from "@/shared/tutorial/action-guide-state";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import { useOperationError, useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { ApplicationBuildSection } from "./ApplicationBuildSection";
import { ApplicationGenerations, useGenerations } from "./ApplicationGenerations";
import { ApplicationInputStatus } from "./ApplicationInputStatus";
import { ApplicationLogsSection } from "./ApplicationLogsSection";
import { ApplicationRuntimeActions } from "./ApplicationRuntimeActions";
import { ApplicationRuntimeSection } from "./ApplicationRuntimeSection";
import { ApplicationSourcePanel } from "./ApplicationSourcePanel";
import { ApplicationVersionInfo } from "./ApplicationVersionInfo";
import { fetchApplicationRuntime, saveDeploymentConfig } from "./api";
import { applicationDetailConfig } from "./application-detail-config";
import { useDeploymentReadiness } from "./deployment-eligibility";
import { type ApplicationForm, deploymentSectionPayload, stateLabel, stateTone } from "./model";

import "./ApplicationDetail.css";

export type ApplicationTab = "source" | "config" | "logs";

export function ApplicationDetail({
  application,
  applicationContextId,
  selectedServiceSlotKey,
  workspace,
  onChanged,
  onClose,
  onDeleted,
  deploymentPanel,
  applicationName,
  requestedAction,
  onRequestedActionHandled,
  onEditAvailabilityChange,
  tab,
  onTabChange,
}: {
  application: Application;
  applicationContextId?: string;
  selectedServiceSlotKey?: string;
  workspace: ProjectWorkspace;
  onChanged: () => void | Promise<void>;
  onClose: () => void;
  onDeleted: () => void;
  deploymentPanel?: string;
  applicationName?: string;
  requestedAction?: "rename" | "delete";
  onRequestedActionHandled?: () => void;
  onEditAvailabilityChange?: (disabled: boolean) => void;
  tab: ApplicationTab;
  onTabChange: (tab: ApplicationTab) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate({ from: "/plugins" });
  const config = useMemo(
    () => applicationDetailConfig(application.id, workspace.applicationDeploymentConfigs),
    [application.id, workspace.applicationDeploymentConfigs],
  );
  const openedPanel = useRef("");

  const [portsDirty, setPortsDirty] = useState(false);
  const [editor, setEditor] = useDeploymentDraft(application.id, "editor", "");
  const [revising, setRevising] = useState(false);
  const configured = !!config.sourceKind && !!config.runtimeKind;
  const setupOnly = !configured || revising;
  const dirty = !!editor || portsDirty || revising;
  const readiness = useDeploymentReadiness(application.id, config);
  const generations = useGenerations(application.id, configured);
  const edit = (value: string) => {
    if (!value) clearDeploymentDraft(application.id);
    setEditor(value);
  };
  useEffect(() => {
    if (tab !== "config" || !deploymentPanel || setupOnly) {
      openedPanel.current = "";
      return;
    }
    const next = `${application.id}/${deploymentPanel}`;
    if (
      openedPanel.current !== next &&
      ["services", "variables", "swarm", "container", "health", "strategy"].includes(
        deploymentPanel,
      ) &&
      !portsDirty &&
      !editor &&
      (deploymentPanel !== "swarm" ||
        (config.runtimeKind === "swarm" && config.services?.some((service) => service.serverId)))
    ) {
      setEditor(deploymentPanel);
    }
    openedPanel.current = next;
    const handle = requestAnimationFrame(() =>
      document
        .querySelector(`[data-deployment-panel="deployment.${deploymentPanel}"]`)
        ?.scrollIntoView?.({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(handle);
  }, [
    tab,
    application.id,
    deploymentPanel,
    setupOnly,
    portsDirty,
    editor,
    config.runtimeKind,
    config.services,
    setEditor,
  ]);
  useEffect(() => {
    if (tab !== "logs" || !selectedServiceSlotKey) return;
    const handle = requestAnimationFrame(() =>
      document.querySelector("[data-ops-selected-service]")?.scrollIntoView?.({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(handle);
  }, [tab, selectedServiceSlotKey]);
  const unloadGuard = useWorkspaceUnloadGuard(dirty);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  useAutomationOpener("deployment.edit", () => setRenameOpen(true));
  useAutomationScope("application-detail", application.id, tab);
  const notice = useOperationNotice();
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: (patch: Partial<ApplicationForm>) =>
      saveDeploymentConfig(application.id, deploymentSectionPayload(patch, config)),
    onSuccess: (saved) => {
      queryClient.setQueryData<ProjectWorkspace>(
        ["deployment-workspace", application.id],
        (current) =>
          current && {
            ...current,
            applicationDeploymentConfigs: current.applicationDeploymentConfigs?.map((item) =>
              item.applicationId === application.id ? saved : item,
            ),
          },
      );
      notice(t("apps.saved"));
      onChanged();
    },
  });
  useOperationError(save.error, t("apps.saveFailed"));
  const disabled = save.isPending;
  useEffect(() => {
    onEditAvailabilityChange?.(dirty || disabled);
  }, [dirty, disabled, onEditAvailabilityChange]);
  useEffect(() => {
    if (!requestedAction) return;
    if (dirty || disabled) {
      onRequestedActionHandled?.();
      return;
    }
    if (requestedAction === "rename") {
      noteGuideFormOpen("application.edit");
      setRenameOpen(true);
    } else {
      setDeleteOpen(true);
    }
    onRequestedActionHandled?.();
  }, [requestedAction, dirty, disabled, onRequestedActionHandled]);

  const remove = useMutation({
    mutationFn: () => deleteDeployment(application.id),
    onSuccess: () => {
      notice(t("apps.deleted"));
      setDeleteOpen(false);
      onDeleted();
      onChanged();
    },
  });
  useOperationError(remove.error, t("apps.deleteFailed"));

  const secrets = useQuery({ queryKey: SECRET_ASSETS_QUERY_KEY, queryFn: fetchSecretAssets });
  useOperationError(secrets.error, t("secrets.loadError"));

  const runtime = useQuery({
    queryKey: ["application-runtime", application.id],
    queryFn: () => fetchApplicationRuntime(application.id),
    enabled: configured,
    refetchInterval: 5000,
  });

  useEffect(() => {
    const snapshot = runtime.data;
    if (!snapshot || !workspace.project?.id) return;
    queryClient.setQueryData<ProjectWorkspace>(
      ["deployment-workspace", application.id],
      (current) => {
        if (!current) return current;
        const previous = current.applications.find(
          (item) => item.id === application.id,
        )?.runtimeSnapshot;
        if (previous?.checkedAt === snapshot.checkedAt) return current;
        return {
          ...current,
          applications: current.applications.map((item) =>
            item.id === application.id ? { ...item, runtimeSnapshot: snapshot } : item,
          ),
        };
      },
    );
  }, [runtime.data, queryClient, application.id, workspace.project?.id]);

  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: unloadGuard,
    shouldBlockFn: ({ current, next }) => {
      const a = current.search as Record<string, unknown>;
      const b = next.search as Record<string, unknown>;
      if (
        !save.isPending &&
        next.pathname === "/servers" &&
        b.tab === "runtime" &&
        (editor === "source" || editor === "services" || editor === "swarm")
      )
        return false;
      return (
        (dirty || save.isPending) &&
        (current.pathname !== next.pathname ||
          a.pluginId !== b.pluginId ||
          a.projectId !== b.projectId ||
          a.applicationId !== b.applicationId ||
          a.deploymentId !== b.deploymentId)
      );
    },
  });

  useEffect(() => {
    if (blocker.status === "blocked" && !dirty && !save.isPending) blocker.proceed();
  }, [blocker, dirty, save.isPending]);

  const saveSection = async (patch: Partial<ApplicationForm>) => {
    await save.mutateAsync(patch);
  };

  const servers = workspace.servers ?? [];
  const assets = secrets.data?.items ?? [];
  const upstreams = verifiedGatewayTargets(runtime.data);
  const gatewayPrefill = (serviceSlotKey?: string) => {
    if (dirty || save.isPending || !applicationContextId) return;
    const selectedUpstreams = verifiedGatewayTargets(runtime.data, serviceSlotKey);
    if (!selectedUpstreams.length || !applicationContextId) return;
    void navigate({
      to: "/plugins",
      search: {
        pluginId: "iquops-tinyslb",
        tab: "access",
        section: "applications",

        gatewayPrefill: JSON.stringify({
          applicationId: applicationContextId,
          applicationName: application.name,
          name: application.deploymentName ?? application.name,
          upstreams: selectedUpstreams,
        }),
      },
    });
  };
  const tabLabels = {
    source: t("apps.tabSource"),
    config: t("deploymentConfig.title"),
    logs: t("apps.tabLogs"),
  };
  const services = (config.services ?? []).map((service) => ({
    ...service,
    replicas: config.swarmRuntime?.replicas?.[service.slotKey] ?? 1,
  }));
  const logServices = [
    ...services,
    ...(runtime.data?.services ?? [])
      .filter((live) => !services.some((s) => s.slotKey === live.serviceSlotKey))
      .map((live) => ({
        slotKey: live.serviceSlotKey,
        serviceName: live.serviceName,
        serverId: live.serverId,
      })),
  ];
  const policyIssue = releaseIssue(config);
  const versionIssue =
    generations.data?.pending || generations.data?.current?.recoveryRequired
      ? t("deploymentConfig.incompleteRelease")
      : generations.data?.previous
        ? t("deploymentConfig.retainedRelease")
        : "";
  const missing =
    application.inputStatus === "unavailable"
      ? t("deploymentConfig.checkVariables")
      : !readiness.sourceReady
        ? t("deploymentConfig.checkSource")
        : !readiness.servicesReady
          ? t("deploymentConfig.checkServices")
          : policyIssue
            ? t(policyIssue)
            : t("deploymentConfig.checkCluster");
  const showGenerations = Boolean(versionIssue || generations.error);
  return (
    <>
      <div className="ops-application-page">
        {!setupOnly && (
          <header
            className="ops-application-page__header"
            data-ops-guide-application={applicationContextId}
          >
            <div className="ops-application-page__heading">
              <div className="ops-application-page__breadcrumb">
                <IqujiButton
                  variant="ghost"
                  className="ops-application-page__back-link"
                  onClick={onClose}
                >
                  {workspace.project?.name}
                </IqujiButton>
                <span className="ops-application-page__separator">/</span>
                <span>{applicationName ?? application.name}</span>
                <span className="ops-application-page__separator">/</span>
                <span
                  className="ops-application-page__current"
                  data-ops-guide-object={application.id}
                >
                  {application.deploymentName ?? application.name}
                </span>
                <IqujiBadge
                  className="ops-deployment-status"
                  tone={stateTone(runtime.data?.status)}
                >
                  {runtime.data
                    ? stateLabel(runtime.data.status, t)
                    : runtime.isError
                      ? t("apps.statusError")
                      : t("apps.statusChecking")}
                </IqujiBadge>
              </div>
            </div>
          </header>
        )}
        <DeploymentSetupCard
          deploymentId={application.id}
          deploymentName={application.deploymentName ?? application.name}
          config={config}
          disabled={dirty || disabled}
          onEditingChange={setRevising}
          onSaved={async (saved) => {
            await onChanged();
            if (
              saved.runtimeKind !== config.runtimeKind &&
              saved.services?.some((service) => !service.serverId)
            ) {
              onTabChange("config");
            }
            void queryClient.invalidateQueries({
              queryKey: ["application-runtime", application.id],
            });
          }}
        >
          {(plan, editPlan) => (
            <>
              <ApplicationBuildSection
                plan={plan}
                editPlan={editPlan}
                applicationId={application.id}
                provider={config.sourceKind}
                dirty={dirty || disabled}
                configured={
                  readiness.ready &&
                  !policyIssue &&
                  !versionIssue &&
                  application.inputStatus !== "unavailable"
                }
                visible
                onChanged={onChanged}
                checking={readiness.checking && !versionIssue}
                missing={versionIssue || missing}
                gatewayAction={
                  <IqujiIconButton
                    compact
                    variant="ghost"
                    label={t("deploymentSetup.configureGateway")}
                    icon={<IqujiIcon decorative name="globe" size={14} />}
                    disabled={dirty || disabled || !applicationContextId || !upstreams.length}
                    onClick={() => gatewayPrefill()}
                  />
                }
              >
                <ApplicationVersionInfo
                  current={generations.data?.current?.id}
                  runtime={runtime.data}
                  loading={runtime.isLoading}
                  failed={runtime.isError}
                  guide={!showGenerations}
                  onDetails={() => onTabChange("logs")}
                />
                <ApplicationRuntimeActions
                  applicationId={application.id}
                  runtime={runtime.data}
                  dirty={dirty || disabled}
                  onChanged={() => {
                    void runtime.refetch();
                    onChanged();
                  }}
                />
              </ApplicationBuildSection>
              <ApplicationRuntimeSection
                selectedServiceSlotKey={selectedServiceSlotKey}
                runtime={runtime.data}
                servers={servers}
                configuredServices={services}
                loading={runtime.isLoading}
                error={runtime.error}
                dirty={dirty}
                applicationId={application.id}
                onChanged={() => {
                  void runtime.refetch();
                  onChanged();
                }}
              >
                {showGenerations && (
                  <ApplicationGenerations applicationId={application.id} snapshot={generations} />
                )}
              </ApplicationRuntimeSection>
            </>
          )}
        </DeploymentSetupCard>
        {!setupOnly && (
          <>
            <div className="ops-application-page__tabs">
              <IqujiTabs
                variant="segmented"
                label={t("apps.title")}
                value={tab}
                onChange={onTabChange}
                tabs={[
                  { label: tabLabels.source, value: "source" },
                  {
                    label: (
                      <span className="ops-row">
                        {tabLabels.config}
                        <ApplicationInputStatus status={application.inputStatus} />
                      </span>
                    ),
                    value: "config",
                  },
                  { label: tabLabels.logs, value: "logs" },
                ]}
              />
            </div>
            <section
              className="ops-application-page__content"
              aria-label={tabLabels[tab]}
              data-tab={tab}
            >
              {(tab === "source" || editor === "source") && (
                <div hidden={tab !== "source"}>
                  <ApplicationSourcePanel
                    visible={tab === "source"}
                    deploymentId={application.id}
                    config={config}
                    servers={servers}
                    secrets={assets}
                    saving={disabled}
                    disabled={portsDirty || (!!editor && editor !== "source")}
                    editing={editor === "source"}
                    onEditingChange={(value) => edit(value ? "source" : "")}
                    onSave={saveSection}
                  />
                </div>
              )}
              {(tab === "config" || (!!editor && editor !== "source") || portsDirty) && (
                <div hidden={tab !== "config"}>
                  <DeploymentConfiguration
                    deploymentId={application.id}
                    config={config}
                    panel={deploymentPanel}
                    editor={editor}
                    onEditor={edit}
                    servers={servers}
                    secrets={assets}
                    outputs={(workspace.availableOutputs ?? []).filter(
                      (o) => o.applicationId !== application.id,
                    )}
                    saving={disabled}
                    disabled={disabled || portsDirty}
                    onSave={saveSection}
                    onChanged={onChanged}
                    onPortsChange={setPortsDirty}
                    readiness={readiness}
                  />
                </div>
              )}
              {tab === "logs" && (
                <ApplicationLogsSection
                  applicationId={application.id}
                  selectedServiceSlotKey={selectedServiceSlotKey}
                  services={logServices}
                  runtime={runtime.data}
                  runtimeLoading={runtime.isLoading}
                  logCommand={config.containerConfig?.logCommand}
                />
              )}
            </section>
          </>
        )}
      </div>
      <DeploymentDialog
        deployment={application}
        applicationId={application.id}
        open={renameOpen}
        onOpenChange={setRenameOpen}
        onSaved={onChanged}
      />
      <IqujiConfirmDialog
        open={deleteOpen}
        title={t("deployments.deleteTitle")}
        description={t("deployments.deleteDesc")}
        closeLabel={t("apps.deleteCloseLabel")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("apps.deleteConfirm")}
        confirmLoading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onOpenChange={setDeleteOpen}
      />
      <IqujiConfirmDialog
        open={blocker.status === "blocked"}
        title={t("common.discardConfirmTitle")}
        description={t("common.discardConfirmDesc")}
        closeLabel={t("common.close")}
        cancelLabel={t("common.continueEditing")}
        confirmLabel={t("common.discardChanges")}
        confirmDisabled={save.isPending}
        onOpenChange={(open) => {
          if (!open && blocker.status === "blocked") blocker.reset();
        }}
        onConfirm={() => {
          if (blocker.status === "blocked") {
            clearDeploymentDraft(application.id);
            blocker.proceed();
          }
        }}
      />
    </>
  );
}
