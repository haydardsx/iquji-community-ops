import { IqujiButton, IqujiCheckbox } from "@iquji-community/web-component";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import type { AvailableOutput, SecretAsset } from "@/contracts/types";
import { ApplicationContainerOverview } from "@/features/projects/ApplicationContainerOverview";
import { FormText } from "@/features/projects/ApplicationFields";
import { ApplicationOutputsSection } from "@/features/projects/ApplicationOutputsSection";
import { ApplicationVariablesSection } from "@/features/projects/ApplicationVariablesSection";
import type { deploymentReadiness } from "@/features/projects/deployment-eligibility";
import { type ApplicationForm, createSectionResolver, formValues } from "@/features/projects/model";
import { useI18n } from "@/shared/i18n";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { ConfigurationSection, type EditorProps, SaveSection } from "./ConfigurationSection";
import { PlanCard } from "./DeploymentSetupCard";
import { DirectPortEditor } from "./DirectPortEditor";
import { ServiceConfiguration } from "./ServiceConfiguration";
import { SwarmConfiguration } from "./SwarmConfiguration";
import { serviceServerIds } from "./services";
import "./deployment-configuration.css";

type VariablesProps = { secrets: SecretAsset[]; outputs: AvailableOutput[] };
type ConfigurationProps = Omit<EditorProps, "editing" | "onEdit"> &
  VariablesProps & {
    editor: string;
    panel?: string;
    readiness: ReturnType<typeof deploymentReadiness>;
    onEditor: (panel: string) => void;
    onPortsChange: (dirty: boolean) => void;
    onChanged: () => void;
  };

function VariableCount({ label, count }: { label: string; count: number }) {
  const { t } = useI18n();
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {count} <small>{t(count === 1 ? "deploymentConfig.item" : "deploymentConfig.items")}</small>
      </dd>
    </div>
  );
}

function VariablesEditor({ props, secrets, outputs }: { props: EditorProps } & VariablesProps) {
  const { t } = useI18n();
  const form = useForm<ApplicationForm>({
    defaultValues: formValues(props.config),
    resolver: createSectionResolver(t, ["variables", "outputs"]),
  });
  return (
    <div className="ops-deploy-variables">
      <ApplicationVariablesSection
        form={form}
        disabled={props.saving}
        secrets={secrets}
        outputs={outputs}
      />
      <ApplicationOutputsSection
        form={form}
        disabled={props.saving}
        secrets={secrets}
        gitSource={props.config.sourceKind === "git"}
      />
      <SaveSection
        saving={props.saving}
        command="deployment.variables.save"
        onSave={form.handleSubmit(async ({ variables, outputs: nextOutputs }) => {
          await props.onSave({ variables, outputs: nextOutputs });
          props.onEdit(false);
        })}
      />
    </div>
  );
}

function HealthEditor({ props }: { props: EditorProps }) {
  const { t } = useI18n();
  const form = useForm<ApplicationForm>({
    defaultValues: formValues(props.config),
    resolver: createSectionResolver(t, ["readinessPath", "readinessCodes"]),
  });
  return (
    <div className="ops-deploy-health-editor">
      <div className="ops-deploy-health-fields">
        <FormText
          name="readinessPath"
          form={form}
          disabled={props.saving}
          label={t("projects.readinessPath")}
          placeholder="/ready"
          required={props.config.releaseStrategy === "continuous"}
        />
        <FormText
          name="readinessCodes"
          form={form}
          disabled={props.saving}
          label={t("projects.readinessCodes")}
          placeholder="200, 204"
        />
      </div>
      <p className="ops-muted">
        {t(
          props.config.releaseStrategy === "continuous"
            ? "projects.healthRequired"
            : "projects.readinessPolicy",
        )}
      </p>
      <SaveSection
        saving={props.saving}
        command="deployment.health.save"
        onSave={form.handleSubmit(async ({ readinessPath, readinessCodes }) => {
          await props.onSave({ readinessPath, readinessCodes });
          props.onEdit(false);
        })}
      />
    </div>
  );
}

function ReleaseEditor({
  props,
  onHealth,
  resume,
}: {
  props: EditorProps;
  onHealth: () => void;
  resume: boolean;
}) {
  const { t } = useI18n();
  const [strategy, setStrategy] = useState(
    resume ? "continuous" : (props.config.releaseStrategy ?? "maintenance"),
  );
  const [confirmed, setConfirmed] = useState(props.config.coexistenceConfirmed ?? false);
  const checkbox = useId();
  const continuous = strategy === "continuous";
  const missingHealth = continuous && !props.config.readiness;
  return (
    <div className="ops-deploy-policy-editor">
      <fieldset
        className="ops-deployment-setup__choices ops-deploy-policy-cards"
        aria-label={t("projects.releaseStrategy")}
      >
        <PlanCard
          title={t("projects.maintenanceRelease")}
          detail={t("projects.maintenanceReleaseHint")}
          icon="clock"
          disabled={props.saving}
          selected={!continuous}
          onClick={() => setStrategy("maintenance")}
        />
        <PlanCard
          title={t("projects.continuousRelease")}
          detail={t("projects.continuousReleaseHint")}
          icon="refresh"
          disabled={props.saving}
          selected={continuous}
          onClick={() => setStrategy("continuous")}
        />
      </fieldset>
      {missingHealth ? (
        <div className="ops-deploy-health-missing">
          <span>{t("projects.healthRequired")}</span>
          <IqujiButton variant="text" compact onClick={onHealth}>
            {t("projects.configureHealth")}
          </IqujiButton>
        </div>
      ) : (
        continuous && (
          <IqujiCheckbox
            id={checkbox}
            label={t("projects.coexistenceConfirmed")}
            checked={confirmed}
            disabled={props.saving}
            onChange={(event) => setConfirmed(event.currentTarget.checked)}
          />
        )
      )}
      <SaveSection
        disabled={missingHealth || (continuous && !confirmed)}
        saving={props.saving}
        command="deployment.release-strategy.save"
        onSave={async () => {
          await props.onSave({
            releaseStrategy: strategy,
            coexistenceConfirmed: continuous && confirmed,
          });
          props.onEdit(false);
        }}
      />
    </div>
  );
}

const advancedPanels = new Set(["container", "health", "strategy", "swarm", "runtime"]);

export function DeploymentConfiguration(props: ConfigurationProps) {
  const { t } = useI18n();
  const {
    deploymentId,
    editor,
    panel,
    config,
    secrets,
    outputs,
    readiness,
    disabled,
    saving,
    onSave,
  } = props;
  const [advanced, setAdvanced] = useState(true);
  useEffect(() => {
    if (advancedPanels.has(editor) || advancedPanels.has(panel ?? "")) setAdvanced(true);
  }, [editor, panel]);
  const [resumeStrategy, setResumeStrategy] = useState(false);
  const section = (key: string): EditorProps => ({
    deploymentId,
    config,
    servers: props.servers,
    saving,
    disabled: disabled || (!!editor && editor !== key),
    editing: editor === key,
    onEdit: (value) => {
      if (!value && key === "health" && resumeStrategy) {
        props.onEditor("strategy");
        return;
      }
      setResumeStrategy(false);
      props.onEditor(value ? key : "");
    },
    onSave,
  });
  const services = section("services");
  const variables = section("variables");
  const health = section("health");
  const release = section("strategy");
  const swarm = config.runtimeKind === "swarm";
  const ids = serviceServerIds(config.services);
  const managerSelected = ids.includes(config.deploymentManagerServerId ?? "");
  const clusterSummary = !ids.length
    ? t(config.services?.length ? "deploymentConfig.unassigned" : "deploymentConfig.noServices")
    : !managerSelected
      ? t("deploymentConfig.managerRequired")
      : t("deploymentConfig.clusterSummary", {
          count: readiness.readyCount,
          total: readiness.total,
        });
  const healthSummary = config.readiness
    ? `${config.readiness.path} · ${config.readiness.statusCodes.join(", ")}`
    : t("deploymentConfig.healthNotConfigured");
  const containerSummary = t("deploymentConfig.containerSummary", {
    ports: config.containerConfig?.ports?.length ?? 0,
    volumes: config.containerConfig?.volumes?.length ?? 0,
  });
  const container = section("container");
  const policyIssue = releaseIssue(config);
  const issues =
    (swarm && managerSelected ? readiness.total - readiness.readyCount : 0) + Number(!!policyIssue);
  return (
    <div className="ops-deployment-config">
      <ServiceConfiguration {...services} />
      <ConfigurationSection
        editor={variables}
        guide="deployment.variables"
        title={t("deploymentConfig.variables")}
        summary={
          <dl className="ops-deploy-variable-summary">
            <VariableCount
              label={t("deploymentConfig.environmentVariables")}
              count={config.environmentVariables?.length ?? 0}
            />
            <VariableCount
              label={t("apps.varOutputs")}
              count={config.outputVariables?.length ?? 0}
            />
          </dl>
        }
      >
        <VariablesEditor props={variables} secrets={secrets} outputs={outputs} />
      </ConfigurationSection>
      <details
        className="ops-deploy-advanced"
        data-deployment-panel="deployment.runtime"
        data-ops-guide-deployment={deploymentId}
        open={advanced}
        onToggle={(e) => setAdvanced(e.currentTarget.open)}
      >
        <summary>
          <strong>{t("deploymentSource.advanced")}</strong>
          <span
            data-warning={!!issues || (swarm && ids.length > 0 && !managerSelected) || undefined}
          >
            {swarm ? clusterSummary : t(strategyKey(config.releaseStrategy))}
            {issues > 0 && ` · ${t("deploymentConfig.issueCount", { count: issues })}`}
            <OpsIcon decorative name="chevron-down" size={13} strokeWidth={1.8} />
          </span>
        </summary>
        <div className="ops-deploy-advanced__rows">
          <ConfigurationSection
            compact
            editor={container}
            guide="deployment.container"
            title={t("deploymentConfig.container")}
            summary={containerSummary}
          >
            <InspectorDrawer
              open
              onClose={() => {
                if (!disabled && !saving) container.onEdit(false);
              }}
              size="lg"
              title={t("deploymentConfig.container")}
              description={containerSummary}
            >
              <div
                className="ops-deploy-container-drawer"
                data-ops-container-deployment={deploymentId}
              >
                <ApplicationContainerOverview
                  config={config}
                  disabled={disabled || saving}
                  saving={saving}
                  onSave={onSave}
                />
                <DirectPortEditor
                  applicationId={deploymentId}
                  config={config}
                  disabled={saving}
                  onSaved={props.onChanged}
                  onDraftChange={props.onPortsChange}
                />
              </div>
            </InspectorDrawer>
          </ConfigurationSection>
          <ConfigurationSection
            compact
            editor={health}
            guide="deployment.health"
            title={t("deploymentConfig.health")}
            summary={healthSummary}
          >
            <HealthEditor
              props={
                resumeStrategy
                  ? { ...health, config: { ...config, releaseStrategy: "continuous" } }
                  : health
              }
            />
          </ConfigurationSection>
          <ConfigurationSection
            compact
            editor={release}
            guide="deployment.strategy"
            title={t("projects.releaseStrategy")}
            summary={t(strategyKey(config.releaseStrategy))}
          >
            <ReleaseEditor
              props={release}
              resume={resumeStrategy}
              onHealth={() => {
                setResumeStrategy(true);
                props.onEditor("health");
              }}
            />
          </ConfigurationSection>
          {swarm && <SwarmConfiguration {...section("swarm")} />}
          {policyIssue && <p className="ops-deploy-health-missing">{t(policyIssue)}</p>}
        </div>
      </details>
    </div>
  );
}

export function releaseIssue(config: EditorProps["config"]) {
  const ports = config.containerConfig?.ports ?? [];
  if (config.releaseStrategy === "continuous") {
    if (!config.readiness) return "projects.healthRequired";
    if (!config.coexistenceConfirmed) return "projects.confirmMigration";
    if (
      config.containerConfig?.volumes?.length ||
      !ports.length ||
      ports.some((p) => p.protocol !== "http" || p.publishedPort)
    )
      return "projects.dualPorts";
  }
  if (config.readiness && !ports.some((port) => port.protocol === "http"))
    return "projects.healthPortRequired";
  return "";
}

function strategyKey(strategy?: "maintenance" | "continuous") {
  return strategy === "continuous" ? "projects.continuousRelease" : "projects.maintenanceRelease";
}
