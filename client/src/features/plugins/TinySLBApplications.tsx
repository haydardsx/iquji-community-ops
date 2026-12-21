import {
  IqujiButton,
  IqujiEmptyState,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Deployment } from "@/contracts/deployments";
import type { PluginInstance } from "@/contracts/plugins";
import type { Application, ApplicationDeploymentConfig, Server } from "@/contracts/types";
import { fetchDeploymentWorkspace } from "@/features/deployments/api";
import { fetchDomains } from "@/features/domains/api";
import { saveDeploymentConfig } from "@/features/projects/api";
import { ProjectRoutesTab } from "@/features/projects/ProjectRoutesTab";
import { errorMessage } from "@/shared/api/client";
import {
  useAutomationForm,
  useAutomationOpener,
  useAutomationScope,
} from "@/shared/desktop/automation-controls";
import { useWorkspaceUnloadGuard } from "@/shared/desktop/workspace-interactions";
import { useI18n } from "@/shared/i18n";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { useOperationNotice } from "@/shared/ui/use-operation-feedback";
import { DirectPortEditor } from "./DirectPortEditor";
import { TinySLBGatewayStatus } from "./TinySLBGatewayStatus";
import "./plugin-project-navigation.css";

const emptyConfig: ApplicationDeploymentConfig = {};

export function TinySLBApplications({
  applicationId,
  asset,
  contextError,
  contextLoading,
  projectId,
  deploymentId,
  routeId,
  gateways,
  instances,
  matching,
  onRefreshDeployments,
  selected,
}: {
  applicationId?: string;
  asset?: Application;
  contextError?: unknown;
  contextLoading: boolean;
  projectId?: string;
  deploymentId?: string;
  routeId?: string;
  gateways: Server[];
  instances: PluginInstance[];
  matching: Deployment[];
  onRefreshDeployments: () => void;
  selected?: Deployment;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const navigate = useNavigate();
  const assetId = asset?.id ?? applicationId;
  const workspace = useQuery({
    queryKey: ["deployment-workspace", selected?.id],
    queryFn: () => fetchDeploymentWorkspace(selected?.id ?? ""),
    enabled: Boolean(projectId && asset && selected),
  });
  const application = workspace.data?.applications.find((item) => item.id === selected?.id);
  const chosen =
    application && workspace.data ? { application, workspace: workspace.data } : undefined;
  const domains = useQuery({ queryKey: ["domains"], queryFn: fetchDomains });
  const [drafts, setDrafts] = useState<{ deploymentId?: string; gateway: boolean; ports: boolean }>(
    { gateway: false, ports: false },
  );
  // 草稿属于当前部署，已确认切换后不能由旧编辑器阻断新目标。
  const gatewayDraft = useCallback(
    (dirty: boolean) =>
      setDrafts((value) => ({
        deploymentId: selected?.id,
        gateway: dirty,
        ports: value.deploymentId === selected?.id && value.ports,
      })),
    [selected?.id],
  );
  const portsDraft = useCallback(
    (dirty: boolean) =>
      setDrafts((value) => ({
        deploymentId: selected?.id,
        gateway: value.deploymentId === selected?.id && value.gateway,
        ports: dirty,
      })),
    [selected?.id],
  );
  const dirty = drafts.deploymentId === selected?.id && (drafts.gateway || drafts.ports);
  const unload = useWorkspaceUnloadGuard(dirty);
  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: unload,
    shouldBlockFn: () => dirty,
  });
  const config =
    chosen?.workspace.applicationDeploymentConfigs?.find(
      (item) => item.applicationId === chosen.application.id,
    ) ?? emptyConfig;
  const refresh = () => {
    for (const key of [
      "project-workspace",
      "deployment-workspace",
      "deployments",
      "application-runtime",
      "plugins",
    ])
      void client.invalidateQueries({ queryKey: [key] });
  };
  const select = (id: string) => {
    if (!matching.some((item) => item.id === id)) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    void navigate({
      to: "/plugins",
      search: (previous: Record<string, unknown>) => ({
        ...previous,
        pluginId: "iquops-tinyslb",
        tab: "access",
        section: "applications",
        applicationId: assetId,
        deploymentId: id,
      }),
    });
  };
  useAutomationScope("tinyslb-applications", chosen?.application.id ?? "", "access", undefined, {
    applicationId: { value: chosen?.application.id, run: select },
  });
  if (!projectId || (!applicationId && !deploymentId))
    return (
      <IqujiEmptyState
        title={t("pluginProject.chooseApplication")}
        body={t("pluginProject.chooseApplicationHint")}
      />
    );
  if (contextLoading || (selected && workspace.isPending))
    return <IqujiLoadingState label={t("common.loading")} />;
  const failure = contextError ?? domains.error ?? workspace.error;
  return (
    <div className="ops-slb-workspace">
      {failure ? (
        <>
          <RequestErrorNotice title={t("slb.loadFailed")} message={errorMessage(failure, t)} />
          <IqujiButton
            variant="secondary"
            onClick={() => {
              onRefreshDeployments();
              void domains.refetch();
              refresh();
            }}
          >
            {t("slb.refresh")}
          </IqujiButton>
        </>
      ) : null}
      {chosen ? (
        <div
          key={chosen.application.id}
          className="ops-slb-workspace"
          data-ops-guide-object={chosen.application.id}
        >
          <ProjectRoutesTab
            applicationId={chosen.application.id}
            selectedRouteId={routeId}
            routes={(chosen.workspace.routes ?? []).filter(
              (route) => route.applicationId === chosen.application.id,
            )}
            domains={domains.data?.items ?? []}
            services={config.swarmRuntime?.services ?? []}
            ports={
              config.swarmRuntime?.ports?.length || config.swarmRuntime?.containerPort === undefined
                ? config.swarmRuntime?.ports
                : undefined
            }
            dirty={false}
            gatewayReady={instances.some(
              (instance) =>
                instance.pluginId === "iquops-tinyslb" &&
                instance.status === "running" &&
                instance.serverId === config.gatewayServerId,
            )}
            onChanged={refresh}
            gatewayField={
              <GatewayBinding
                applicationId={chosen.application.id}
                config={config}
                gateways={gateways}
                onSaved={refresh}
                onDraftChange={gatewayDraft}
              />
            }
          />
          {config.gatewayServerId ? (
            <details className="ops-gateway-readiness">
              <summary>{t("pluginRuntime.readinessTitle")}</summary>
              <TinySLBGatewayStatus
                gateways={gateways}
                serverId={config.gatewayServerId}
                applicationId={chosen.application.id}
                routeId={routeId}
                fixedServer
                compactHeader
              />
            </details>
          ) : null}
          {!routeId ? (
            <DirectPortEditor
              applicationId={chosen.application.id}
              config={config}
              onSaved={refresh}
              onDraftChange={portsDraft}
            />
          ) : null}
        </div>
      ) : (
        <IqujiEmptyState
          title={t(
            !asset || (deploymentId && !selected)
              ? "deployments.unavailable"
              : matching.length
                ? "pluginProject.chooseDeployment"
                : "pluginProject.noGatewayDeployment",
          )}
          body={t(
            !asset || (deploymentId && !selected)
              ? "pluginProject.unavailableHint"
              : matching.length
                ? "pluginProject.chooseDeploymentHint"
                : "pluginProject.noGatewayDeploymentHint",
          )}
        />
      )}
      <IqujiConfirmDialog
        open={blocker.status === "blocked"}
        title={t("common.discardConfirmTitle")}
        confirmLabel={t("common.discardChanges")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onConfirm={() => {
          if (blocker.status === "blocked") {
            blocker.proceed();
          }
        }}
        onOpenChange={(open) => {
          if (!open && blocker.status === "blocked") blocker.reset();
        }}
      >
        {t("common.discardConfirmDesc")}
      </IqujiConfirmDialog>
    </div>
  );
}

function GatewayBinding({
  applicationId,
  config,
  gateways,
  onSaved,
  onDraftChange,
}: {
  applicationId: string;
  config: ApplicationDeploymentConfig;
  gateways: Server[];
  onSaved: () => void;
  onDraftChange: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const notice = useOperationNotice();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(config.gatewayServerId ?? "");
  const [baseline, setBaseline] = useState(config.gatewayServerId ?? "");
  const dirty = value !== baseline;
  const incoming = useRef(config.gatewayServerId);
  useEffect(() => {
    if (incoming.current === config.gatewayServerId) return;
    incoming.current = config.gatewayServerId;
    if (!dirty) {
      setBaseline(config.gatewayServerId ?? "");
      setValue(config.gatewayServerId ?? "");
    }
  }, [config.gatewayServerId, dirty]);
  const save = useMutation({
    mutationFn: () => saveDeploymentConfig(applicationId, { gatewayServerId: value }),
    onSuccess: () => {
      setBaseline(value);
      setOpen(false);
      notice(t("slb.gatewaySaved"));
      onSaved();
    },
  });
  useEffect(() => onDraftChange(dirty || save.isPending), [dirty, save.isPending, onDraftChange]);
  const reset = () => {
    setBaseline(config.gatewayServerId ?? "");
    setValue(config.gatewayServerId ?? "");
    save.reset();
  };
  const edit = () => {
    reset();
    setOpen(true);
  };
  const close = () => {
    reset();
    setOpen(false);
  };
  useAutomationOpener("application.gateway", edit);
  useAutomationForm(
    "application.gateway",
    open,
    applicationId,
    { gatewayServerId: value },
    { gatewayServerId: setValue },
    close,
    () => save.mutateAsync(),
  );
  const options = [
    { value: "", label: t("slb.gatewayNone") },
    ...gateways.map((server) => ({ value: server.id, label: server.name })),
  ];
  if (value && !options.some((option) => option.value === value))
    options.push({ value, label: t("slb.gatewayUnavailable") });
  return (
    <div className="ops-slb-binding" data-ops-guide-form={open ? "application.gateway" : undefined}>
      <div className="ops-slb-binding__controls">
        <div className="ops-slb-binding__select">
          <IqujiSelect
            aria-label={t("slb.gatewayServer")}
            value={value}
            options={options}
            disabled={!open || save.isPending}
            onValueChange={(next) => setValue(next ?? "")}
            data-ops-guide-field="gatewayServerId"
          />
        </div>
        {open ? (
          <div className="ops-row">
            <IqujiButton
              compact
              variant="secondary"
              disabled={save.isPending}
              onClick={close}
              data-ops-guide-command="close"
            >
              {t("common.cancel")}
            </IqujiButton>
            <IqujiButton
              compact
              loading={save.isPending}
              disabled={!dirty}
              onClick={() => save.mutate()}
              data-ops-guide-command="submit"
            >
              {t("common.save")}
            </IqujiButton>
          </div>
        ) : (
          <IqujiButton
            compact
            variant="secondary"
            onClick={edit}
            data-ops-guide-open="application.gateway"
          >
            {t("common.edit")}
          </IqujiButton>
        )}
      </div>
      {save.error ? (
        <RequestErrorNotice title={t("slb.saveFailed")} message={errorMessage(save.error, t)} />
      ) : null}
    </div>
  );
}
