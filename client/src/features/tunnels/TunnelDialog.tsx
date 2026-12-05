import { IqujiButton, IqujiField, IqujiInput, IqujiSelect } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { FrpTunnel, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { fetchDomains } from "@/features/domains/api";
import { fetchPluginInstances, pluginQueryKey } from "@/features/plugins/api";
import { PluginInstallDrawer } from "@/features/plugins/PluginInstallDrawer";
import { SharedEnvironmentDrawer } from "@/features/servers/SharedEnvironmentDrawer";
import { errorMessage } from "@/shared/api/client";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { toOperationRun } from "@/shared/operations/task-response";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { ActionGuideCard } from "@/shared/tutorial/ActionGuideOverlay";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { createTunnel, previewTunnel, updateTunnel } from "./api";
import {
  applyEntrypoint,
  createDefaultMapping,
  createProbeMapping,
  MAPPING_LIMIT,
  mappingToInput,
  tunnelServerBlockReason,
  tunnelServerLabel,
  tunnelServerNeedsPreparation,
} from "./mappings";
import { TunnelGatewayDependency } from "./TunnelGatewayDependency";
import { TunnelMappingFields } from "./TunnelMappingFields";
import { TunnelWorkflowReview } from "./TunnelWorkflowReview";
import type { FrpTunnelDetail, FrpTunnelMapping, TunnelDraft, TunnelMappingInput } from "./types";
import { useTunnelCertificateFlow } from "./use-tunnel-certificate-flow";

type MappingRow = { id: string; value: TunnelMappingInput };

export function TunnelDialog({
  activeServerIds,
  open,
  servers,
  tunnel,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  servers: Server[];
  tunnel?: FrpTunnel | FrpTunnelDetail | null;
  activeServerIds: Set<string>;
  onOpenChange: (open: boolean) => void;
  onSaved: (tunnelId?: string) => void;
}) {
  const isEdit = Boolean(tunnel);
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const operation = useConfirmedOperation();
  const resetOperation = operation.reset;
  const sequence = useRef(0);
  const toRows = (values: TunnelMappingInput[]): MappingRow[] =>
    values.map((value) => {
      sequence.current += 1;
      return { id: `mapping-${sequence.current}`, value };
    });
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [prepareFrps, setPrepareFrps] = useState(false);
  const [dependencyOpen, setDependencyOpen] = useState<"gateway" | "environment" | null>(null);
  const [gatewayServerId, setGatewayServerId] = useState("");
  const [serverId, setServerId] = useState("");
  const [frpsBindPort, setFrpsBindPort] = useState(7000);
  const [rows, setRows] = useState<MappingRow[]>(() => [
    { id: "mapping-0", value: createDefaultMapping() },
  ]);
  const domains = useQuery({ enabled: open, queryFn: fetchDomains, queryKey: ["domains"] });
  const domainNames = domains.data?.items.map((domain) => domain.name).sort() ?? [];
  const certificates = useTunnelCertificateFlow(
    open,
    domains.data?.items ?? [],
    servers,
    gatewayServerId || serverId,
  );
  const plugins = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    enabled: open,
  });
  const mainVisible = open && !dependencyOpen && !certificates.overlayOpen;
  const updateMutation = useMutation({
    mutationFn: ({ id, draft }: { id: string; draft: TunnelDraft }) => updateTunnel(id, draft),
    onSuccess: (updated) => {
      onSaved(updated.id);
      onOpenChange(false);
    },
  });
  const mappings = rows.map((row) => row.value);
  const draft: TunnelDraft = {
    frpsBindPort,
    mappings,
    name: name.trim(),
    serverId,
    ...(!isEdit && prepareFrps ? { prepareFrps: true } : {}),
    ...(mappings.some((item) => item.publicDomain)
      ? { gatewayServerId: gatewayServerId || serverId }
      : {}),
  };
  const refreshServerStatus = (id: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["servers"] }),
      queryClient.invalidateQueries({ queryKey: ["server-health", id] }),
    ]);
  const previewMutation = useMutation({
    mutationFn: (request: TunnelDraft) => previewTunnel(request, tunnel?.id),
    onSuccess: (_, request) => refreshServerStatus(request.serverId),
  });

  const instanceAbsent = (id: string) =>
    plugins.isSuccess &&
    !plugins.data.items.some((item) => item.pluginId === "iquops-frps" && item.serverId === id);
  const serverOptions = servers.map((server) => {
    const absent = instanceAbsent(server.id);
    const reason = tunnelServerBlockReason(server, activeServerIds, !isEdit, absent);
    const label = tunnelServerLabel(server, t);
    return {
      disabled: Boolean(reason),
      label: reason
        ? `${label} · ${t(reason)}`
        : tunnelServerNeedsPreparation(server, absent)
          ? `${label} · ${t("tunnels.prepareAvailable")}`
          : label,
      value: server.id,
    };
  });
  const firstAvailableServerId = serverOptions.find((option) => !option.disabled)?.value;
  const selectedServer = serverOptions.find((option) => option.value === serverId);
  const serverEligible = Boolean(selectedServer && !selectedServer.disabled);
  // 编辑可保留已有的服务器绑定，重新选择时必须使用已核验的服务器。
  const keepsBinding = Boolean(selectedServer && tunnel?.serverId === serverId);

  // 只在打开或目标切换时重置表单，资产和服务器列表刷新不覆盖输入。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 依赖刻意收窄
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setPrepareFrps(false);
    setGatewayServerId(tunnel?.gatewayServerId ?? "");
    setDependencyOpen(null);
    previewMutation.reset();
    resetOperation();
    updateMutation.reset();
    if (tunnel) {
      setName(tunnel.name);
      setServerId(tunnel.serverId);
      setFrpsBindPort(tunnel.frpsBindPort || 7000);
      const existing = (tunnel.mappings as unknown as FrpTunnelMapping[]) ?? [];
      setRows(toRows(existing.length ? existing.map(mappingToInput) : [createDefaultMapping()]));
      return;
    }
    setName("");
    setServerId(firstAvailableServerId ?? "");
    setFrpsBindPort(7000);
    setRows(toRows([createDefaultMapping()]));
  }, [open, tunnel]);

  useEffect(() => {
    if (open && !tunnel && firstAvailableServerId) {
      setServerId((current) => current || firstAvailableServerId);
    }
  }, [open, tunnel, firstAvailableServerId]);
  const preview = previewMutation.data;

  const selectedServerAsset = servers.find((item) => item.id === serverId);
  const serverMetrics = selectedServerAsset?.health?.metrics as ServerRuntimeMetrics | undefined;
  const needsFrps =
    tunnelServerNeedsPreparation(selectedServerAsset, instanceAbsent(serverId)) ||
    preview?.tunnelPreview?.prepareFrps === true;
  const hasDomain = mappings.some((mapping) => Boolean(mapping.publicDomain));
  const selectedGateway = servers.find((item) => item.id === (gatewayServerId || serverId));
  const gatewayOptions = servers
    .filter(
      (item) =>
        item.id === serverId ||
        plugins.data?.items.some(
          (instance) =>
            instance.pluginId === "iquops-tinyslb" &&
            instance.serverId === item.id &&
            instance.status === "running",
        ),
    )
    .map((item) => {
      const metrics = item.health?.metrics as ServerRuntimeMetrics | undefined;
      const differentCluster =
        item.id !== serverId &&
        (!serverMetrics?.swarmClusterId ||
          metrics?.swarmClusterId !== serverMetrics.swarmClusterId);
      return {
        value: item.id,
        label: differentCluster
          ? `${item.name} · ${t("tunnels.gatewayDifferentCluster")}`
          : item.name,
        disabled: differentCluster,
      };
    });
  const targetReady =
    name.trim().length > 0 &&
    (serverEligible || keepsBinding) &&
    mappings.every(
      (mapping) =>
        mapping.name.trim() && (mapping.targetType === "http_probe" || mapping.localPort > 0),
    );
  const canSubmit =
    name.trim().length > 0 &&
    (serverEligible || keepsBinding) &&
    mappings.length > 0 &&
    mappings.every(
      (mapping) =>
        mapping.name.trim().length > 0 &&
        mapping.frpsProxyPort >= 1024 &&
        (mapping.targetType === "http_probe" || mapping.localPort > 0) &&
        (mapping.publicDomain
          ? domainNames.includes(mapping.publicDomain)
          : mapping.publicScheme !== "https"),
    ) &&
    (isEdit || !needsFrps || prepareFrps) &&
    (isEdit ||
      mappings.every(
        (mapping) => mapping.publicScheme !== "https" || certificates.ready(mapping.publicDomain),
      ));

  const save = async () => {
    if (isEdit && tunnel) {
      await updateMutation.mutateAsync({ id: tunnel.id, draft });
      return;
    }
    let createdID: string | undefined;
    return operation
      .submit({
        action: "start_frp_tunnel",
        targetKind: "frp_tunnel_run",
        label: t("tunnels.createAndStartAction"),
        create: async (requestKey) => {
          const created = await createTunnel(draft, requestKey);
          createdID = created.tunnel.id;
          return toOperationRun(created.task);
        },
      })
      .then((run) => {
        onSaved(createdID);
        onOpenChange(false);
        return run;
      });
  };

  const clearPreview = () => {
    previewMutation.reset();
    updateMutation.reset();
  };
  const updateRow = (id: string, next: TunnelMappingInput) => {
    clearPreview();
    setRows((current) => current.map((row) => (row.id === id ? { ...row, value: next } : row)));
  };

  const addRow = (make: (existing: TunnelMappingInput[]) => TunnelMappingInput) => {
    clearPreview();
    setRows((current) => [...current, ...toRows([make(current.map((row) => row.value))])]);
  };

  const saving = operation.isPending || previewMutation.isPending || updateMutation.isPending;

  useAutomationForm(
    isEdit ? "tunnel.edit" : "tunnel.create",
    mainVisible && plugins.isSuccess,
    tunnel?.id ?? serverId,
    {
      name,
      serverId,
      gatewayServerId: gatewayServerId || serverId,
      frpsBindPort: String(frpsBindPort),
    },
    {
      name: setName,
      serverId: (value) => {
        if (!serverOptions.some((row) => row.value === value && !row.disabled))
          throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
        setServerId(value);
        setGatewayServerId("");
        setPrepareFrps(false);
        clearPreview();
      },
      gatewayServerId: (value) => {
        if (!gatewayOptions.some((item) => item.value === value && !item.disabled))
          throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
        setGatewayServerId(value);
        clearPreview();
      },
      frpsBindPort: (value) => {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          throw Error("AUTOMATION_FIELD_INVALID");
        setFrpsBindPort(port);
      },
    },
    () => onOpenChange(false),
    async () => {
      if (!canSubmit || saving) throw Error("AUTOMATION_FORM_INVALID");
      if (step < 2) {
        setStep(2);
        throw Error("AUTOMATION_FORM_INVALID");
      }
      if (isEdit) return save();
      const checked = await previewMutation.mutateAsync(draft);
      if (checked.process?.decision?.allowed === false) throw Error("AUTOMATION_FORM_INVALID");
      return save();
    },
  );
  return (
    <>
      <InspectorDrawer
        description={isEdit ? t("tunnels.dialogEditHint") : undefined}
        footer={
          <>
            <IqujiButton
              data-ops-guide-command="close"
              variant="secondary"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </IqujiButton>
            {step > 0 ? (
              <IqujiButton variant="secondary" disabled={saving} onClick={() => setStep(step - 1)}>
                {t("tunnels.previousStep")}
              </IqujiButton>
            ) : null}
            {step < 2 ? (
              <IqujiButton disabled={saving || !targetReady} onClick={() => setStep(step + 1)}>
                {t("tunnels.nextStep")}
              </IqujiButton>
            ) : (
              <>
                <IqujiButton
                  disabled={
                    saving ||
                    !(serverEligible || keepsBinding) ||
                    (needsFrps && !prepareFrps && !isEdit)
                  }
                  onClick={() => previewMutation.mutate(draft)}
                  variant="secondary"
                >
                  {t("tunnels.btnPreflight")}
                </IqujiButton>
                <IqujiButton
                  data-ops-guide-command="submit"
                  disabled={!canSubmit || saving}
                  loading={saving}
                  onClick={async () => {
                    try {
                      if (isEdit) {
                        await save();
                        return;
                      }
                      const result = await previewMutation.mutateAsync(draft);
                      if (result.process?.decision?.allowed === false) return;
                      await save();
                    } catch {
                      void refreshServerStatus(serverId);
                    }
                  }}
                >
                  {isEdit ? t("tunnels.btnSave") : t("tunnels.btnSaveAndStart")}
                </IqujiButton>
              </>
            )}
          </>
        }
        onClose={() => {
          if (operation.isPending || updateMutation.isPending) return;
          onOpenChange(false);
        }}
        open={mainVisible}
        size="md"
        title={
          isEdit
            ? t("tunnels.dialogEditNamed", { name: tunnel?.name ?? "" })
            : t("tunnels.newTunnel")
        }
      >
        <div
          data-ops-guide-form={tunnel ? "tunnel.edit" : "tunnel.create"}
          className="ops-form-stack"
        >
          <ol className="ops-tunnel-steps" aria-label={t("tunnels.createSteps")}>
            {["tunnels.stepTarget", "tunnels.stepAccess", "tunnels.stepConfirm"].map(
              (key, index) => (
                <li key={key} aria-current={index === step ? "step" : undefined}>
                  <span>{index + 1}</span>
                  {t(key as "tunnels.stepTarget")}
                </li>
              ),
            )}
          </ol>
          {open && <ActionGuideCard form={tunnel ? "tunnel.edit" : "tunnel.create"} />}
          {step === 0 ? (
            <div className="ops-form-grid">
              <IqujiField className="ops-col-span-2" label={t("tunnels.fieldTunnelName")} required>
                <IqujiInput
                  autoFocus
                  onChange={(event) => {
                    clearPreview();
                    setName(event.currentTarget.value);
                  }}
                  placeholder={t("tunnels.fieldTunnelPlaceholder")}
                  data-ops-guide-field="name"
                  value={name}
                />
              </IqujiField>
              <IqujiField
                description={
                  servers.length > 0 && (!firstAvailableServerId || selectedServer?.disabled)
                    ? t("tunnels.serverPluginCheckHint")
                    : undefined
                }
                label={t("tunnels.fieldServer")}
                required
              >
                <IqujiSelect
                  disabled={saving}
                  onValueChange={(value) => {
                    if (!serverOptions.some((option) => option.value === value && !option.disabled))
                      return;
                    clearPreview();
                    setServerId(value ?? "");
                    setGatewayServerId("");
                    setPrepareFrps(false);
                  }}
                  options={serverOptions}
                  placeholder={t("tunnels.selectReadyServer")}
                  data-ops-guide-field="serverId"
                  value={serverEligible || keepsBinding ? serverId : null}
                />
              </IqujiField>
              <IqujiField label={t("tunnels.fieldFrpsPort")}>
                <IqujiInput
                  min={1024}
                  onChange={(event) => {
                    clearPreview();
                    setFrpsBindPort(Number(event.currentTarget.value) || 0);
                  }}
                  type="number"
                  data-ops-guide-field="frpsBindPort"
                  value={frpsBindPort}
                />
              </IqujiField>
            </div>
          ) : null}

          {step < 2 ? (
            <section className="ops-form-section">
              <div className="ops-tunnel-mapping-form__head">
                <h2 className="ops-form-section__title">
                  {t("tunnels.sectionMappings", { count: mappings.length })}
                </h2>
                <div className="ops-tunnel-mapping__actions">
                  <IqujiButton
                    compact
                    disabled={mappings.length >= MAPPING_LIMIT}
                    onClick={() => addRow(createDefaultMapping)}
                    variant="secondary"
                  >
                    <IqujiIcon decorative name="plus" />
                    {t("tunnels.typeLocalService")}
                  </IqujiButton>
                  <IqujiButton
                    compact
                    disabled={mappings.length >= MAPPING_LIMIT}
                    onClick={() => addRow(createProbeMapping)}
                    variant="secondary"
                  >
                    <IqujiIcon decorative name="radar" />
                    {t("tunnels.typeHttpProbe")}
                  </IqujiButton>
                </div>
              </div>
              {domains.isError ? (
                <RequestErrorNotice
                  title={t("tunnels.domainAssetsLoadFailed")}
                  message={errorMessage(domains.error)}
                />
              ) : null}
              <div className="ops-tunnel-mapping-list">
                {rows.map((row, index) => (
                  <TunnelMappingFields
                    section={step === 0 ? "target" : "access"}
                    certificateField={certificates.field(row.value.publicDomain)}
                    domainNames={domainNames}
                    domainsLoading={domains.isPending}
                    index={index}
                    key={row.id}
                    mapping={row.value}
                    onChange={(next) => updateRow(row.id, next)}
                    onEntrypointChange={(next) =>
                      updateRow(row.id, applyEntrypoint(row.value, next))
                    }
                    onRemove={
                      rows.length > 1
                        ? () => {
                            clearPreview();
                            setRows((current) => current.filter((item) => item.id !== row.id));
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
            </section>
          ) : null}
          {step === 1 && hasDomain ? (
            <div className="ops-form-stack">
              <IqujiField label={t("tunnels.gatewayServer")}>
                <IqujiSelect
                  value={gatewayServerId || serverId}
                  options={gatewayOptions}
                  data-ops-guide-field="gatewayServerId"
                  onValueChange={(value) => {
                    setGatewayServerId(value ?? "");
                    clearPreview();
                  }}
                />
              </IqujiField>
              <TunnelGatewayDependency
                server={selectedGateway}
                onConfigure={() => setDependencyOpen("gateway")}
              />
            </div>
          ) : null}

          {step === 2 ? (
            <TunnelWorkflowReview
              draft={draft}
              server={selectedServerAsset}
              gateway={hasDomain ? selectedGateway : undefined}
              preview={preview}
              needsFrps={needsFrps}
              editing={isEdit}
              onEnvironment={() => setDependencyOpen("environment")}
              onPrepare={(value) => {
                setPrepareFrps(value);
                clearPreview();
              }}
            />
          ) : null}

          {previewMutation.isError ? (
            <RequestErrorNotice
              title={t("tunnels.preflightError")}
              message={errorMessage(previewMutation.error)}
            />
          ) : null}
          {updateMutation.isError ? (
            <RequestErrorNotice
              title={t("tunnels.saveFailed")}
              message={errorMessage(updateMutation.error)}
            />
          ) : null}
        </div>
      </InspectorDrawer>
      {certificates.editor}
      {dependencyOpen === "gateway" ? (
        <PluginInstallDrawer
          open
          pluginId="iquops-tinyslb"
          serverId={gatewayServerId || serverId}
          onClose={() => {
            setDependencyOpen(null);
            void refreshServerStatus(serverId);
          }}
        />
      ) : null}
      <SharedEnvironmentDrawer
        serverId={serverId}
        open={dependencyOpen === "environment"}
        onClose={() => setDependencyOpen(null)}
      />
    </>
  );
}
