import { IqujiButton } from "@iquji-community/web-component";
import type { SecretAsset, Server, ServerRuntimeMetrics } from "@/contracts/types";
import { DeploymentServerPicker } from "@/features/deployments/DeploymentServerPicker";
import { PlanStep } from "@/features/deployments/DeploymentSetupCard";
import { secretSupports } from "@/features/secrets/secrets-model";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { ApplicationCommandField } from "./ApplicationCommandField";
import { type ConfigFormProps, FormSelect, FormText } from "./ApplicationFields";
import { packageManagerLabels, packageManagers } from "./application-source";
import { RegistrySyncSection } from "./RegistrySyncSection";

const packagePlaceholders = {
  apt: { packageName: "nginx", version: "1.24.0", baseImage: "debian:bookworm-slim" },
  dnf: { packageName: "nginx", version: "1.24.0", baseImage: "rockylinux:9" },
  yum: { packageName: "nginx", version: "1.20.1", baseImage: "rockylinux:9" },
  npm: { packageName: "@example/cli", version: "1.0.0", baseImage: "node:22-alpine" },
  pypi: { packageName: "uvicorn", version: "0.30.0", baseImage: "python:3.12-slim" },
};

export function gitCredentialOptions(
  secrets: SecretAsset[],
  currentRef: string | undefined,
  t: (key: string) => string,
) {
  const usable = secrets.filter(
    (item) =>
      secretSupports(item, "git_token") &&
      item.secretRef &&
      item.materialStatus !== "missing" &&
      item.materialStatus !== "pending",
  );
  const options: Array<{ label: string; value: string; disabled?: boolean }> = [
    { label: t("projects.noCredential"), value: "" },
    ...usable.map((item) => ({
      label: `${item.name} · ${item.maskedSummary ?? t("projects.masked")}`,
      value: item.secretRef ?? "",
    })),
  ];
  if (currentRef && !usable.some((item) => item.secretRef === currentRef)) {
    options.push({ disabled: true, label: t("projects.credentialUnavailable"), value: currentRef });
  }
  return options;
}

type SourceProps = ConfigFormProps & {
  servers: Server[];
  secrets: SecretAsset[];
  advanced: boolean;
  onAdvancedChange: (expanded: boolean) => void;
};

function AdvancedSource({
  form,
  disabled,
  servers,
  secrets,
  advanced,
  onAdvancedChange,
}: SourceProps) {
  const { t } = useI18n();
  const git = form.watch("source.provider") === "git";
  const selected = new Set([
    ...(git ? [form.watch("buildServerId")] : []),
    ...form.watch("services").map((service) => service.serverId),
  ]);
  const inherited = servers
    .filter((server) => selected.has(server.id))
    .map((server) => {
      const configured = server.platformProfile?.dockerRegistryMirrorUrl;
      const observed = (server.health?.metrics as ServerRuntimeMetrics | undefined)
        ?.dockerRegistryMirrors;
      const mirrors =
        typeof configured === "string" && configured ? configured : observed?.join(", ");
      return `${server.name} · ${mirrors || t(observed ? "projects.mirrorDefault" : "servers.notProbed")}`;
    });
  const override = form.watch("source.registryMirrorUrl").trim();
  const { source, registry } = form.formState.errors;
  const invalid =
    source?.registryMirrorUrl ||
    (git && (source?.sourcePath || source?.jenkinsfilePath || registry));

  return (
    <div className="ops-source-advanced">
      <IqujiButton
        compact
        variant="text"
        disabled={disabled}
        aria-expanded={advanced}
        onClick={() => onAdvancedChange(!advanced)}
        iconStart={
          <OpsIcon decorative name={advanced ? "chevron-down" : "chevron-right"} size={14} />
        }
      >
        {t("deploymentSource.advanced")}
      </IqujiButton>
      {!advanced && invalid && (
        <span role="alert" className="ops-field-error">
          {t("deploymentSource.advancedError")}
        </span>
      )}
      {advanced && (
        <div className="ops-form-stack">
          {git && (
            <div className="ops-form-grid">
              <FormText
                form={form}
                disabled={disabled}
                name="source.sourcePath"
                label={t("deploymentSource.path")}
                required
              />
              <FormText
                form={form}
                disabled={disabled}
                name="source.jenkinsfilePath"
                label={t("projects.jenkinsfilePath")}
                required
              />
            </div>
          )}
          <FormText
            form={form}
            disabled={disabled}
            name="source.registryMirrorUrl"
            label={t("projects.pullMirror")}
            placeholder={t("projects.inheritPullMirror")}
            help={[t("projects.pullMirrorHelp"), ...(override ? [] : inherited)].join(" · ")}
          />
          {git && <RegistrySyncSection form={form} disabled={disabled} secrets={secrets} />}
        </div>
      )}
    </div>
  );
}

function PackageSteps({
  form,
  disabled,
  step,
  onEdit,
}: ConfigFormProps & { step: number; onEdit: (step: number) => void }) {
  const { t } = useI18n();
  const source = form.watch("source");
  const placeholder = packagePlaceholders[source.packageManager];
  const fields = { form, disabled };
  return (
    <>
      <PlanStep
        number={1}
        title={t("deploymentSource.package")}
        value={`${packageManagerLabels[source.packageManager]} · ${source.packageName}@${source.version}`}
        active={step === 1}
        onEdit={() => onEdit(1)}
      >
        <div className="ops-form-grid ops-source-package">
          <FormSelect
            {...fields}
            name="source.packageManager"
            label={t("projects.packageManager")}
            options={packageManagers.map((value) => ({
              label: packageManagerLabels[value],
              value,
            }))}
          />
          <FormText
            {...fields}
            name="source.packageName"
            label={t("projects.packageName")}
            placeholder={placeholder.packageName}
            required
          />
          <FormText
            {...fields}
            name="source.version"
            label={t("projects.packageVersion")}
            placeholder={placeholder.version}
            required
          />
        </div>
      </PlanStep>
      {step >= 2 && (
        <PlanStep
          number={2}
          title={t("projects.baseImage")}
          value={source.baseImage}
          active={step === 2}
          onEdit={() => onEdit(2)}
        >
          <FormText
            {...fields}
            name="source.baseImage"
            label={t("projects.imageReference")}
            placeholder={placeholder.baseImage}
            required
          />
        </PlanStep>
      )}
      {step === 3 && (
        <PlanStep number={3} title={t("deploymentSource.command")} active onEdit={() => onEdit(3)}>
          <div data-ops-guide-field="source.command.text">
            <ApplicationCommandField
              {...fields}
              name="source.command"
              label={t("projects.imageDefaultCommand")}
              variant="embedded"
              required
            />
          </div>
        </PlanStep>
      )}
    </>
  );
}

export function ApplicationSourceSection({
  deploymentId,
  runtimeKind,
  step,
  onEdit,
  onReadyChange,
  ...props
}: SourceProps & {
  deploymentId: string;
  runtimeKind: "docker" | "swarm";
  step: number;
  onEdit: (step: number) => void;
  onReadyChange: (ready: boolean) => void;
}) {
  const { form, disabled, servers, secrets } = props;
  const { t } = useI18n();
  const source = form.watch("source");
  const buildServerId = form.watch("buildServerId");
  const variables = form.watch("variables").filter((variable) => variable.stage === "build");
  const fields = { form, disabled };
  if (source.provider === "package")
    return <PackageSteps {...fields} step={step} onEdit={onEdit} />;
  if (source.provider === "image") {
    return (
      <PlanStep number={1} title={t("deploymentSource.image")} active onEdit={() => onEdit(1)}>
        <FormText
          {...fields}
          name="source.image"
          label={t("projects.imageReference")}
          placeholder="registry.example.org/team/service:1.0"
          required
        />
        <AdvancedSource {...props} />
      </PlanStep>
    );
  }
  return (
    <>
      <PlanStep
        number={1}
        title={t("deploymentSource.repository")}
        value={`${source.repositoryUrl} · ${source.ref}`}
        active={step === 1}
        onEdit={() => onEdit(1)}
      >
        <FormText
          {...fields}
          name="source.repositoryUrl"
          label={t("projects.repoUrl")}
          placeholder="https://git.example.org/team/repo.git"
          required
        />
        <div className="ops-form-grid">
          <FormSelect
            {...fields}
            name="source.refType"
            label={t("projects.refType")}
            options={[
              { label: t("projects.refTypeBranch"), value: "branch" },
              { label: t("projects.refTypeTag"), value: "tag" },
              { label: t("projects.refTypeCommit"), value: "commit" },
            ]}
          />
          <FormText {...fields} name="source.ref" label={t("projects.ref")} required />
        </div>
      </PlanStep>
      {step >= 2 && (
        <PlanStep
          number={2}
          title={t("deploymentSource.server")}
          value={servers.find((server) => server.id === buildServerId)?.name}
          active={step === 2}
          onEdit={() => onEdit(2)}
        >
          <div data-ops-guide-field="buildServerId">
            <DeploymentServerPicker
              deploymentId={deploymentId}
              runtimeKind={runtimeKind}
              phase="build"
              servers={servers}
              selected={buildServerId ? [buildServerId] : []}
              onChange={([id]) => {
                form.clearErrors("buildServerId");
                form.setValue("buildServerId", id ?? "", { shouldDirty: true });
              }}
              onReadyChange={onReadyChange}
              disabled={disabled}
            />
          </div>
          {form.formState.errors.buildServerId && (
            <span className="ops-field-error" role="alert">
              {form.formState.errors.buildServerId.message}
            </span>
          )}
        </PlanStep>
      )}
      {step === 3 && (
        <PlanStep
          number={3}
          title={t("deploymentSource.parameters")}
          active
          onEdit={() => onEdit(3)}
        >
          <FormSelect
            {...fields}
            name="source.authSecretRef"
            label={t("projects.authSecret")}
            options={gitCredentialOptions(secrets, source.authSecretRef, t)}
          />
          {variables.length > 0 && (
            <div className="ops-source-variables">
              <span>{t("deploymentSource.variableNames")}</span>
              <code>{variables.map((item) => item.key).join(", ")}</code>
            </div>
          )}
          <AdvancedSource {...props} />
        </PlanStep>
      )}
    </>
  );
}
