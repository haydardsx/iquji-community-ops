import {
  IqujiButton,
  IqujiField,
  IqujiIconButton,
  IqujiInput,
} from "@iquji-community/web-component";
import { useState } from "react";
import type { Server } from "@/contracts/types";
import { swarmReadiness, useServerChecks } from "@/features/projects/deployment-eligibility";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { ConfigurationSection, type EditorProps, SaveSection } from "./ConfigurationSection";
import { DeploymentServerPicker, ServerRepair, serverIssue } from "./DeploymentServerPicker";
import { PlanStep } from "./DeploymentSetupCard";
import { useDeploymentDraft } from "./deployment-draft";
import { serviceServerIds } from "./services";
import "./swarm-configuration.css";

export function SwarmConfiguration(props: EditorProps) {
  const { t } = useI18n();
  const { servers, config } = props;
  const ids = serviceServerIds(config.services);
  const candidates = servers.filter((s) => ids.includes(s.id));
  const manager = candidates.find((s) => s.id === config.deploymentManagerServerId);
  return (
    <ConfigurationSection
      title={t("deploymentConfig.runtime")}
      editor={{ ...props, disabled: props.disabled || !ids.length }}
      guide="deployment.swarm"
      compact
      summary={
        manager?.name ??
        t(
          ids.length
            ? "deploymentConfig.managerRequired"
            : config.services?.length
              ? "deploymentConfig.unassigned"
              : "deploymentConfig.noServices",
        )
      }
    >
      <SwarmEditor key={props.deploymentId} {...props} servers={candidates} />
    </ConfigurationSection>
  );
}

type NodeCheck = ReturnType<typeof swarmReadiness>["nodes"][number];

function NodeCard({
  node,
  server,
  manager,
  checking,
  refresh,
  disabled,
}: {
  node: NodeCheck;
  server?: Server;
  manager: boolean;
  checking: boolean;
  refresh: () => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const { id, state, check } = node;
  const ready = state === "ready";
  const problem = !server
    ? t("projects.invalidServerScope")
    : checking
      ? t("deploymentSetup.checking")
      : state === "missing" || state === "blocked"
        ? t(serverIssue(check))
        : ready
          ? t(manager ? "deploymentSetup.ready" : "deploymentConfig.sameCluster")
          : t(`deploymentSwarm.${state}`);
  const role =
    check?.role === "manager"
      ? t("deploymentConfig.manager")
      : check?.role === "worker"
        ? t("deploymentConfig.worker")
        : "";
  const showRepair =
    server &&
    !checking &&
    !ready &&
    state !== "managerPending" &&
    state !== "missing" &&
    check?.action !== "probe";
  return (
    <div
      className="ops-deploy-node ops-swarm-check"
      data-ready={ready}
      data-checking={checking || undefined}
    >
      <div className="ops-swarm-check__title">
        <strong>{server?.name ?? id}</strong>
        <span>
          {t(manager ? "deploymentSwarm.selectedManager" : "deploymentSwarm.serviceNode")}
        </span>
      </div>
      {check && state !== "blocked" && (
        <span>
          {t("deploymentSwarm.dockerReady")}
          {role && state !== "notJoined" && ` · Swarm ${role}`}
        </span>
      )}
      <div className="ops-swarm-check__status">
        {!checking && (
          <OpsIcon decorative name={ready ? "check-circle" : "circle-alert"} size={15} />
        )}
        <span>{problem}</span>
      </div>
      {showRepair && (
        <div className="ops-deploy-node__actions">
          <ServerRepair
            serverId={id}
            check={check && { ...check, action: check.action ?? "swarm" }}
            refresh={refresh}
            disabled={disabled}
          />
        </div>
      )}
    </div>
  );
}

const maxReplicas = 2147483647;
const validReplicas = (count: number) =>
  Number.isInteger(count) && count >= 1 && count <= maxReplicas;

function ReplicaCard({
  service,
  server,
  count,
  index,
  onChange,
}: {
  service: string;
  server?: Server;
  count: number;
  index: number;
  onChange: (count: number) => void;
}) {
  const { t } = useI18n();
  const valid = validReplicas(count);
  return (
    <div className="ops-deploy-node ops-swarm-replica">
      <span className="ops-deployment-setup__copy">
        <strong>{service}</strong>
        <small>{server?.name}</small>
      </span>
      <div className="ops-swarm-replica__control">
        <IqujiIconButton
          label={t("deploymentSwarm.decrease", { service })}
          compact
          icon={<OpsIcon decorative name="minus" size={14} />}
          disabled={!valid || count === 1}
          onClick={() => onChange(count - 1)}
        />
        <IqujiInput
          aria-label={t("deploymentSwarm.replicaCount", { service })}
          aria-invalid={!valid}
          data-ops-guide-field={`services.${index}.replicas`}
          type="number"
          min={1}
          max={maxReplicas}
          value={Number.isNaN(count) ? "" : count}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        />
        <IqujiIconButton
          label={t("deploymentSwarm.increase", { service })}
          compact
          icon={<OpsIcon decorative name="plus" size={14} />}
          disabled={count === maxReplicas}
          onClick={() => onChange(valid ? count + 1 : 1)}
        />
      </div>
      {!valid && (
        <span className="ops-field-error" role="alert">
          {t("deploymentSwarm.replicasInvalid")}
        </span>
      )}
    </div>
  );
}

function SwarmEditor({ deploymentId, config, servers, saving, onEdit, onSave }: EditorProps) {
  const { t } = useI18n();
  const [step, setStep] = useDeploymentDraft(deploymentId, "swarm.step", 1);
  const [managerId, setManagerId] = useDeploymentDraft(
    deploymentId,
    "swarm.manager",
    config.deploymentManagerServerId ?? "",
  );
  const [counts, setCounts] = useDeploymentDraft<Record<string, number>>(
    deploymentId,
    "swarm.replicas",
    config.swarmRuntime?.replicas ?? {},
  );
  const [network, setNetwork] = useDeploymentDraft(
    deploymentId,
    "swarm.network",
    config.swarmRuntime?.overlayNetwork ?? "",
  );
  const [selectable, setSelectable] = useState(false);
  const services = (config.services ?? []).map((s) => ({ ...s, replicas: counts[s.slotKey] ?? 1 }));
  const serverById = new Map(servers.map((s) => [s.id, s]));
  const manager = serverById.get(managerId);
  const ids = serviceServerIds(services);
  const query = useServerChecks(
    deploymentId,
    "swarm",
    "swarm",
    manager?.id,
    !!manager && step >= 2,
  );
  const rows = query.isError
    ? undefined
    : query.data?.servers.filter((row) => serverById.has(row.serverId));
  const { nodes, readyCount, clusterReady } = swarmReadiness(ids, managerId, rows);
  const checked = t("deploymentConfig.clusterSummary", { count: readyCount, total: ids.length });
  const refresh = () => void query.refetch();
  const replicasReady = services.every((service) => validReplicas(service.replicas));
  const total = services.reduce((sum, service) => sum + service.replicas, 0);
  const networkValid = !network.trim() || /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(network.trim());
  // 跳转后保留编辑进度。探测结果变化时重新展示未通过的检查，不能跳过检查直接保存。
  const current = !manager ? 1 : step > 2 && !clusterReady ? 2 : step;
  const canContinue =
    current === 1 ? manager && selectable : current === 2 ? clusterReady : replicasReady;
  const canSave = !!manager && clusterReady && replicasReady && networkValid;
  return (
    <fieldset className="ops-deployment-setup__form ops-swarm-editor" disabled={saving}>
      <PlanStep
        number={1}
        title={t("deploymentSetup.clusterManager")}
        active={current === 1}
        value={manager?.name}
        onEdit={() => setStep(1)}
      >
        <div data-ops-guide-field="deploymentManagerServerId">
          <DeploymentServerPicker
            deploymentId={deploymentId}
            servers={servers}
            phase="service"
            runtimeKind="swarm"
            selected={manager ? [manager.id] : []}
            disabled={saving}
            onReadyChange={setSelectable}
            onChange={([id]) => setManagerId(id ?? "")}
          />
        </div>
      </PlanStep>
      {current >= 2 && (
        <PlanStep
          number={2}
          title={t("deploymentSwarm.checks")}
          active={current === 2}
          value={checked}
          onEdit={() => setStep(2)}
        >
          <div className="ops-deploy-node-grid" aria-live="polite">
            {nodes.map((node) => (
              <NodeCard
                key={node.id}
                node={node}
                server={serverById.get(node.id)}
                manager={node.id === managerId}
                checking={query.isLoading}
                refresh={refresh}
                disabled={saving}
              />
            ))}
          </div>
        </PlanStep>
      )}
      {current >= 3 && (
        <PlanStep
          number={3}
          title={t("deploymentConfig.replicas")}
          active={current === 3}
          value={t("deploymentConfig.countReplicas", { count: total })}
          onEdit={() => setStep(3)}
        >
          <div className="ops-deploy-node-grid">
            {services.map(({ serviceName, serverId, slotKey, replicas }, index) => (
              <ReplicaCard
                key={slotKey}
                index={index}
                service={serviceName}
                server={serverById.get(serverId)}
                count={replicas}
                onChange={(count) => setCounts((prev) => ({ ...prev, [slotKey]: count }))}
              />
            ))}
          </div>
        </PlanStep>
      )}
      {current === 4 && (
        <PlanStep number={4} title={t("deploymentSwarm.network")} active onEdit={() => setStep(4)}>
          <IqujiField
            label={t("deploymentSwarm.networkName")}
            error={!networkValid ? t("deploymentSwarm.networkInvalid") : undefined}
          >
            <IqujiInput
              value={network}
              onChange={(e) => setNetwork(e.target.value)}
              placeholder={t("deploymentSwarm.networkDefault")}
              data-ops-guide-field="overlayNetwork"
            />
          </IqujiField>
        </PlanStep>
      )}
      {current === 4 ? (
        <SaveSection
          command="deployment.swarm.save"
          disabled={!canSave}
          saving={saving}
          onSave={async () => {
            if (!canSave) return;
            await onSave({
              deploymentManagerServerId: managerId,
              services,
              overlayNetwork: network.trim(),
            });
            onEdit(false);
          }}
        />
      ) : (
        <div className="ops-deployment-setup__actions">
          {current === 2 && (
            <>
              <span aria-live="polite">{checked}</span>
              <IqujiButton
                variant="secondary"
                loading={query.isFetching}
                onClick={refresh}
                iconStart={<OpsIcon decorative name="refresh" size={14} />}
              >
                {t("deploymentConfig.recheck")}
              </IqujiButton>
            </>
          )}
          <IqujiButton disabled={saving || !canContinue} onClick={() => setStep(current + 1)}>
            {t("deploymentSource.next")}
          </IqujiButton>
        </div>
      )}
    </fieldset>
  );
}
