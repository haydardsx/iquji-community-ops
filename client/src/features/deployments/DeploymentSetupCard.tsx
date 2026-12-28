import { IqujiButton, IqujiIconButton } from "@iquji-community/web-component";
import { type ReactNode, useState } from "react";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { saveDeploymentConfig } from "@/features/projects/api";
import { errorMessage } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { type IqujiIconName, OpsIcon } from "@/shared/ui/ops-icon";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import { serviceServerIds } from "./services";
import "./deployment-setup-card.css";

type Setup = {
  source?: ApplicationDeploymentConfig["sourceKind"];
  mode?: "single" | "cluster";
  runtime?: ApplicationDeploymentConfig["runtimeKind"];
};
type Step = "source" | "mode" | "runtime";

function setupFrom(config?: ApplicationDeploymentConfig): Setup {
  const runtime = config?.runtimeKind;
  return {
    source: config?.sourceKind,
    mode: runtime === "swarm" ? "cluster" : runtime === "docker" ? "single" : undefined,
    runtime,
  };
}

function nextStep(setup: Setup): Step {
  if (!setup.source) return "source";
  if (!setup.mode) return "mode";
  return "runtime";
}

export function PlanStep({
  number,
  title,
  value,
  active,
  onEdit,
  children,
}: {
  number: number;
  title: string;
  value?: string;
  active: boolean;
  onEdit: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  if (!active && !value) return null;
  return (
    <section className="ops-deployment-setup__step" data-active={active || undefined}>
      <div className="ops-deployment-setup__heading">
        <span className="ops-deployment-setup__number" aria-hidden="true">
          {active ? number : <OpsIcon decorative name="check" size={14} strokeWidth={2} />}
        </span>
        <h3>{title}</h3>
        {!active && (
          <>
            <strong>{value}</strong>
            <IqujiButton
              compact
              variant="text"
              aria-label={t("deploymentSetup.edit", { name: title })}
              onClick={onEdit}
            >
              {t("common.edit")}
            </IqujiButton>
          </>
        )}
      </div>
      {active && (
        <fieldset className="ops-deployment-setup__choices" aria-label={title}>
          {children}
        </fieldset>
      )}
    </section>
  );
}

export function PlanCard({
  title,
  detail,
  icon,
  selected,
  disabled,
  status,
  onClick,
}: {
  title: string;
  detail?: string;
  icon: IqujiIconName;
  selected?: boolean;
  disabled?: boolean;
  status?: string;
  onClick?: () => void;
}) {
  return (
    <IqujiButton
      className="ops-deployment-setup__choice"
      variant="ghost"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      allowLabelWrap
    >
      <OpsIcon decorative name={icon} size={21} />
      <span className="ops-deployment-setup__copy">
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      {status && <span className="ops-deployment-setup__status">{status}</span>}
      {selected !== undefined && (
        <span aria-hidden="true" className="ops-deployment-setup__indicator">
          {selected && <OpsIcon decorative name="check" size={13} strokeWidth={2.5} />}
        </span>
      )}
    </IqujiButton>
  );
}

/** 部署方案只描述来源、部署方式和运行方式。服务器在服务配置中选择。 */
export function DeploymentSetupCard({
  deploymentId,
  deploymentName,
  children,
  config,
  onSaved,
  onEditingChange,
  disabled,
}: {
  deploymentId: string;
  deploymentName?: string;
  children?: (plan: ReactNode, editPlan: ReactNode) => ReactNode;
  config?: ApplicationDeploymentConfig;
  onSaved: (saved: ApplicationDeploymentConfig) => void | Promise<void>;
  onEditingChange?: (editing: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const configured = Boolean(config?.sourceKind && config.runtimeKind);
  const [draft, setDraft] = useState<Setup | undefined>();
  const [revising, setRevising] = useState<Step>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>();
  const editing = Boolean(draft) || !configured;
  const setup = draft ?? setupFrom(config);
  const { source, mode, runtime } = setup;
  const step = revising ?? nextStep(setup);
  const cluster = mode === "cluster";
  const reassign =
    runtime === "docker" &&
    config?.runtimeKind === "swarm" &&
    serviceServerIds(config.services).length > 1;
  const canSave = !saving && step === "runtime" && Boolean(source && runtime);
  const sourceNames = {
    git: t("projects.sourceGit"),
    image: t("projects.imageSource"),
    package: t("projects.packageSource"),
  };
  const runtimeLabel = t(cluster ? "deploymentSetup.swarm" : "deploymentSetup.singleDocker");
  const runtimeStep = t(
    cluster ? "deploymentSetup.clusterStep" : "deploymentSetup.singleServerStep",
  );
  const choose = (next: Partial<Setup>) => {
    const changedSource = next.source !== undefined && next.source !== setup.source;
    const changedMode = next.mode !== undefined && next.mode !== setup.mode;
    setDraft({
      ...setup,
      ...next,
      ...(changedSource ? { mode: undefined, runtime: undefined } : {}),
      ...(changedMode ? { runtime: undefined } : {}),
    });
    setRevising(undefined);
    setSaveError(undefined);
  };
  const edit = (key: Step) => {
    setRevising(key);
    setSaveError(undefined);
  };
  const save = async () => {
    if (!canSave || !source || !runtime) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      const saved = await saveDeploymentConfig(deploymentId, {
        sourceKind: source,
        runtimeKind: runtime,
      });
      await onSaved(saved);
      setDraft(undefined);
      setRevising(undefined);
      onEditingChange?.(false);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    const plan = (
      <div
        className="ops-deployment-plan"
        data-ops-guide-form="deployment.setup"
        data-ops-guide-deployment={deploymentId}
      >
        <h2>{t("deploymentSetup.title")}</h2>
        <dl className="ops-deployment-setup__summary">
          <div>
            <dt>{t("deploymentSetup.source")}</dt>
            <dd>{source && sourceNames[source]}</dd>
          </div>
          <div>
            <dt>{t("deploymentSetup.method")}</dt>
            <dd>{t(cluster ? "deploymentSetup.cluster" : "deploymentSetup.singleHost")}</dd>
          </div>
          <div>
            <dt>{runtimeStep}</dt>
            <dd>{runtimeLabel}</dd>
          </div>
        </dl>
      </div>
    );
    const editPlan = (
      <IqujiIconButton
        icon={<OpsIcon decorative name="pencil" size={14} strokeWidth={1.75} />}
        label={t("deploymentSetup.edit", { name: t("deploymentSetup.title") })}
        disabled={disabled}
        onClick={() => {
          choose({});
          onEditingChange?.(true);
        }}
        data-ops-guide-open="deployment.setup.edit"
      />
    );
    return (
      <section className="ops-deployment-overview">
        {children ? (
          children(plan, editPlan)
        ) : (
          <>
            {plan}
            {editPlan}
          </>
        )}
      </section>
    );
  }

  return (
    <section
      className="ops-deployment-setup"
      data-ops-guide-form="deployment.setup"
      data-ops-guide-deployment={deploymentId}
    >
      <header className="ops-deployment-setup__header">
        <h2>
          {deploymentName ? `${deploymentName} · ` : null}
          {t("deploymentSetup.title")}
        </h2>
        {configured && (
          <IqujiButton
            compact
            variant="secondary"
            disabled={saving}
            onClick={() => {
              onEditingChange?.(false);
              setDraft(undefined);
              setRevising(undefined);
              setSaveError(undefined);
            }}
          >
            {t("common.cancel")}
          </IqujiButton>
        )}
      </header>
      <fieldset disabled={saving} className="ops-deployment-setup__form">
        <PlanStep
          number={1}
          title={t("deploymentSetup.source")}
          value={source && sourceNames[source]}
          active={step === "source"}
          onEdit={() => edit("source")}
        >
          <PlanCard
            icon="code"
            title={sourceNames.git}
            detail={t("deploymentSetup.sourceGitDetail")}
            selected={source === "git"}
            onClick={() => choose({ source: "git" })}
          />
          <PlanCard
            icon="container"
            title={sourceNames.image}
            detail={t("deploymentSetup.sourceImageDetail")}
            selected={source === "image"}
            onClick={() => choose({ source: "image" })}
          />
          <PlanCard
            icon="boxes"
            title={sourceNames.package}
            detail={t("deploymentSetup.sourcePackageDetail")}
            selected={source === "package"}
            onClick={() => choose({ source: "package" })}
          />
          <PlanCard
            icon="upload"
            title={t("deploymentSetup.sourceLocal")}
            detail={t("deploymentSetup.sourceLocalDetail")}
            status={t("deploymentSetup.unavailable")}
            disabled
          />
        </PlanStep>
        {source && (
          <PlanStep
            number={2}
            title={t("deploymentSetup.method")}
            value={mode && t(cluster ? "deploymentSetup.cluster" : "deploymentSetup.singleHost")}
            active={step === "mode"}
            onEdit={() => edit("mode")}
          >
            <PlanCard
              icon="server"
              title={t("deploymentSetup.singleHost")}
              detail={t("deploymentSetup.singleHostDetail")}
              selected={mode === "single"}
              onClick={() => choose({ mode: "single" })}
            />
            <PlanCard
              icon="network"
              title={t("deploymentSetup.cluster")}
              detail={t("deploymentSetup.clusterDetail")}
              selected={mode === "cluster"}
              onClick={() => choose({ mode: "cluster" })}
            />
          </PlanStep>
        )}
        {mode && (
          <PlanStep
            number={3}
            title={runtimeStep}
            value={runtime && runtimeLabel}
            active={step === "runtime"}
            onEdit={() => edit("runtime")}
          >
            <PlanCard
              icon={cluster ? "network" : "container"}
              title={runtimeLabel}
              selected={Boolean(runtime)}
              onClick={() => choose({ runtime: cluster ? "swarm" : "docker" })}
            />
            <PlanCard
              icon={cluster ? "boxes" : "hard-drive"}
              title={cluster ? "Kubernetes" : t("deploymentSetup.bareMetal")}
              detail={
                !cluster && (source === "git" || source === "image")
                  ? t("deploymentSetup.bareMetalSourceUnavailable")
                  : undefined
              }
              status={
                cluster || source === "package" ? t("deploymentSetup.unavailable") : undefined
              }
              disabled
            />
            {saveError ? (
              <RequestErrorNotice
                title={t("common.opFailed")}
                message={errorMessage(saveError, t)}
              />
            ) : null}
            <div className="ops-deployment-setup__actions">
              {reassign && !saveError && (
                <span className="ops-deployment-setup__hint" role="status">
                  {t("deploymentConfig.switchToSingle", { count: config.services?.length ?? 0 })}
                </span>
              )}
              <IqujiButton
                disabled={!canSave}
                loading={saving}
                onClick={() => void save()}
                data-ops-guide-command="deployment.setup.save"
              >
                {t("common.save")}
              </IqujiButton>
            </div>
          </PlanStep>
        )}
      </fieldset>
    </section>
  );
}
