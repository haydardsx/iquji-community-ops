import { IqujiButton, IqujiIconButton, IqujiTooltip } from "@iquji-community/web-component";
import { useId, useState } from "react";
import type { ApplicationDeploymentConfig, SecretAsset, Server } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { CopyButton } from "@/shared/ui/copy-button";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { packageManagerLabels } from "./application-source";
import { commandDraft } from "./command-arguments";
import { registryFormValues } from "./registry-sync";
import "./ApplicationSourceSection.css";

type SourceField = { label: string; value?: string; copyValue?: string };

function SourceFields({ fields }: { fields: SourceField[] }) {
  return (
    <dl className="ops-source-summary__fields">
      {fields.map(({ label, value, copyValue }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {copyValue ? (
              <RecordSnippet
                inline
                alwaysCopy
                label={label}
                value={copyValue}
                truncateLength={44}
              />
            ) : (
              value || "—"
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RepositoryAddress({ label, url }: { label: string; url: string }) {
  // 仅省略主机和仓库名之间的目录，提示和复制都使用原地址。
  const parts = /^((?:https|ssh):\/\/[^/]+)\/.+\/([^/]+\/?)$/u.exec(url);
  return (
    <>
      <IqujiTooltip className="ops-source-summary__url-tip" content={url}>
        <code className="ops-source-summary__url">
          {parts ? (
            <>
              <span>{parts[1]}</span>
              <span className="ops-source-summary__ellipsis">/…/</span>
              <span>{parts[2]}</span>
            </>
          ) : (
            url
          )}
        </code>
      </IqujiTooltip>
      <CopyButton key={url} label={label} value={url} />
    </>
  );
}

function AdvancedSourceFields({ fields }: { fields: SourceField[] }) {
  const { t } = useI18n();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="ops-source-summary__advanced">
      <IqujiButton
        className="ops-source-summary__toggle"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <span>
          <OpsIcon
            decorative
            name={expanded ? "chevron-down" : "chevron-right"}
            size={13}
            strokeWidth={1.8}
          />
          {t("deploymentSource.advanced")}
        </span>
        <span className="ops-source-summary__state">
          <span className="ops-source-summary__count">
            {t(fields.length === 1 ? "deploymentSource.oneItem" : "deploymentSource.itemCount", {
              count: fields.length,
            })}
          </span>
          {t(expanded ? "deploymentSource.collapse" : "deploymentSource.expand")}
        </span>
      </IqujiButton>
      <div id={id} className="ops-source-summary__body" hidden={!expanded}>
        <SourceFields fields={fields} />
      </div>
    </div>
  );
}

export function ApplicationSourceOverview({
  config,
  servers,
  secrets,
  disabled,
  onEdit,
}: {
  config: ApplicationDeploymentConfig;
  servers: Server[];
  secrets: SecretAsset[];
  disabled: boolean;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const source = config.sourceConfig;
  const git = source?.provider === "git" ? source : undefined;
  const pkg =
    source && source.provider !== "git" && source.provider !== "image" ? source : undefined;
  const refLabel = t(
    git?.refType === "tag"
      ? "projects.refTypeTag"
      : git?.refType === "commit"
        ? "projects.refTypeCommit"
        : "projects.refTypeBranch",
  );
  const label = git
    ? t("projects.repoUrl")
    : pkg
      ? packageManagerLabels[pkg.provider]
      : t("projects.imageReference");
  const value =
    git?.repositoryUrl ??
    (pkg ? `${pkg.packageName}@${pkg.version}` : source?.provider === "image" ? source.image : "");

  const fields: SourceField[] = [];
  const advanced: SourceField[] = [];
  if (git) {
    const buildServer = servers.find((server) => server.id === config.buildServerId);
    const credential = git.authSecretRef
      ? secrets.find((secret) => secret.secretRef === git.authSecretRef)
      : undefined;
    fields.push(
      {
        label: t("deploymentSource.server"),
        value: buildServer?.name ?? t("common.notConfigured"),
      },
      {
        label: t("projects.authSecret"),
        value:
          credential &&
          credential.materialStatus !== "missing" &&
          credential.materialStatus !== "pending"
            ? [credential.name, credential.maskedSummary].filter(Boolean).join(" · ")
            : git.authSecretRef
              ? t("projects.credentialUnavailable")
              : t("projects.noCredential"),
      },
    );
    advanced.push(
      { label: t("deploymentSource.path"), copyValue: git.sourcePath },
      { label: t("projects.jenkinsfilePath"), copyValue: git.jenkinsfilePath },
    );
  }
  if (pkg) {
    fields.push(
      { label: t("projects.baseImage"), copyValue: pkg.baseImage },
      {
        label: t("deploymentSource.command"),
        copyValue: commandDraft(pkg.command, pkg.shellEntrypoint).text,
      },
    );
  }
  if (source?.provider === "git" || source?.provider === "image") {
    advanced.push({
      label: t("projects.pullMirror"),
      copyValue: source.registryMirrorUrl,
      value: t("projects.inheritPullMirror"),
    });
    if (git) {
      const registry = registryFormValues(config.deliveryConfig?.registrySync);
      advanced.push({
        label: t("projects.registrySync"),
        copyValue: registry.mode === "enabled" ? registry.repository : undefined,
        value: t(registry.mode === "enabled" ? "common.notConfigured" : "projects.registryOff"),
      });
    }
  }

  return (
    <section className="ops-source-summary" aria-label={t("projects.sourceOverviewTitle")}>
      <div className="ops-source-summary__main">
        <div className="ops-source-summary__origin">
          {!value ? (
            <span className="ops-muted">{t("deploymentSource.sourceEmpty")}</span>
          ) : (
            <>
              <span className="ops-source-summary__segment">
                <span className="ops-source-summary__label">{label}</span>
                {git ? (
                  <RepositoryAddress label={label} url={value} />
                ) : (
                  <RecordSnippet
                    inline
                    alwaysCopy
                    label={label}
                    value={value}
                    truncateLength={38}
                  />
                )}
              </span>
              {git && (
                <span className="ops-source-summary__segment ops-source-summary__ref">
                  <span className="ops-source-summary__label">{refLabel}</span>
                  <RecordSnippet
                    inline
                    alwaysCopy
                    value={git.ref}
                    label={refLabel}
                    truncateLength={16}
                  />
                </span>
              )}
            </>
          )}
        </div>
        <IqujiIconButton
          compact
          className="ops-source-summary__edit"
          label={t(git ? "deploymentSource.editRepository" : "deploymentSource.editSource")}
          icon={<OpsIcon decorative name="pencil" size={14} strokeWidth={1.75} />}
          data-ops-guide-open="application.source"
          disabled={disabled}
          onClick={onEdit}
        />
      </div>
      {fields.length > 0 && <SourceFields fields={fields} />}
      {advanced.length > 0 && <AdvancedSourceFields key={config.applicationId} fields={advanced} />}
    </section>
  );
}
