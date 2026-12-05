import { IqujiButton, IqujiDiagnosticBanner, IqujiTag } from "@iquji-community/web-component";
import { IqujiIcon } from "@iquji-community/web-icons";
import { useMemo } from "react";
import type {
  ApplicationDeploymentConfig,
  SecretAsset,
  Server,
  ServerRuntimeMetrics,
} from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { FieldHelp } from "@/shared/ui/field-help";
import { packageManagerLabels, packageManagers } from "./application-source";

function formatCommandSummary(argv?: string[], shellEntrypoint?: boolean) {
  if (!argv?.length) return "";
  if (shellEntrypoint && argv.length >= 3 && argv[0] === "/bin/sh" && argv[1] === "-c") {
    return argv[2];
  }
  return argv.join(" ");
}

/** 来源与发布页签中的来源只读概览面板（使用 community-web 设置分区呈现）。 */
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
  const isPackageProvider = Boolean(
    source?.provider && (packageManagers as readonly string[]).includes(source.provider),
  );
  const provider = isPackageProvider ? "package" : source?.provider === "image" ? "image" : "git";

  const providerLabel =
    provider === "git"
      ? "Git + Jenkins"
      : provider === "image"
        ? t("projects.imageSource")
        : t("projects.packageSource");

  const mirrorText = useMemo(() => {
    const explicit =
      source && "registryMirrorUrl" in source ? source.registryMirrorUrl?.trim() : "";
    if (explicit) return explicit;
    const nodeIds = new Set(
      provider === "git"
        ? [config.buildServerId, config.deploymentManagerServerId].filter(Boolean)
        : (config.swarmRuntime?.services ?? []).map((slot) => slot.serverId).filter(Boolean),
    );
    const inherited = servers
      .filter((server) => nodeIds.has(server.id))
      .map((server) => {
        const configured = server.platformProfile?.dockerRegistryMirrorUrl;
        const observed = (server.health?.metrics as ServerRuntimeMetrics | undefined)
          ?.dockerRegistryMirrors;
        if (typeof configured === "string" && configured) {
          return `${server.name} · ${configured}`;
        }
        return `${server.name} · ${observed?.join(", ") || t("projects.inheritPullMirror")}`;
      });
    return inherited.length ? inherited.join("；") : t("projects.inheritPullMirror");
  }, [config, provider, servers, source, t]);

  const rows = useMemo(() => {
    const base: Array<{ id: string; label: string; value: React.ReactNode }> = [
      {
        id: "provider",
        label: t("projects.provider"),
        value: (
          <IqujiTag
            iconStart={
              <IqujiIcon
                decorative
                name={provider === "git" ? "code" : provider === "image" ? "container" : "boxes"}
                size={13}
              />
            }
            tone="info"
          >
            {providerLabel}
          </IqujiTag>
        ),
      },
    ];

    if (provider === "git") {
      const git = source?.provider === "git" ? source : undefined;
      const buildServer = servers.find((s) => s.id === config.buildServerId);
      const authSecret = secrets.find((s) => s.secretRef === git?.authSecretRef);
      const sync = (config.deliveryConfig as Record<string, any> | undefined)?.registrySync as
        | { enabled?: boolean; imageRepository?: string; registryUsername?: string }
        | undefined;
      const refTypeLabel =
        git?.refType === "tag"
          ? t("projects.refTypeTag")
          : git?.refType === "commit"
            ? t("projects.refTypeCommit")
            : t("projects.refTypeBranch");

      base.push(
        {
          id: "repo",
          label: t("projects.repoUrl"),
          value: git?.repositoryUrl ? (
            <span className="ops-overview-inline-meta">
              <code className="ops-overview-code">{git.repositoryUrl}</code>
              <IqujiTag size="sm" tone="neutral">
                {refTypeLabel}: {git.ref || "main"}
              </IqujiTag>
            </span>
          ) : (
            <span className="ops-muted">{t("common.notConfigured")}</span>
          ),
        },
        {
          id: "auth",
          label: t("projects.authSecret"),
          value: authSecret ? (
            <span>
              {authSecret.name}
              {authSecret.maskedSummary ? ` · ${authSecret.maskedSummary}` : ""}
            </span>
          ) : (
            <span className="ops-muted">{t("projects.noCredential")}</span>
          ),
        },
        {
          id: "build",
          label: t("projects.buildServer"),
          value: (
            <span className="ops-overview-inline-meta">
              {buildServer ? (
                <span>{buildServer.name}</span>
              ) : (
                <span className="ops-muted">{t("projects.serverNone")}</span>
              )}
              <code className="ops-overview-code">{git?.jenkinsfilePath || "Jenkinsfile"}</code>
              {git?.sourcePath && git.sourcePath !== "." ? (
                <code className="ops-overview-code">{git.sourcePath}</code>
              ) : null}
            </span>
          ),
        },
        {
          id: "mirror",
          label: t("projects.pullMirror"),
          value: <span className="ops-overview-text">{mirrorText}</span>,
        },
        {
          id: "registry",
          label: t("projects.registrySync"),
          value: sync?.enabled ? (
            <span className="ops-overview-inline-meta">
              <IqujiTag size="sm" tone="success">
                {t("projects.registryOn")}
              </IqujiTag>
              <code className="ops-overview-code">{sync.imageRepository}</code>
              {sync.registryUsername ? (
                <span className="ops-muted">{sync.registryUsername}</span>
              ) : null}
            </span>
          ) : (
            <span className="ops-muted">{t("projects.registryOff")}</span>
          ),
        },
      );
    } else if (provider === "image") {
      const imageRef = source?.provider === "image" ? source.image : "";
      base.push(
        {
          id: "image",
          label: t("projects.imageReference"),
          value: imageRef ? (
            <code className="ops-overview-code">{imageRef}</code>
          ) : (
            <span className="ops-muted">{t("common.notConfigured")}</span>
          ),
        },
        {
          id: "mirror",
          label: t("projects.pullMirror"),
          value: <span className="ops-overview-text">{mirrorText}</span>,
        },
      );
    } else {
      const pkg =
        isPackageProvider && source && source.provider !== "git" && source.provider !== "image"
          ? source
          : undefined;
      const cmdPreview = pkg ? formatCommandSummary(pkg.command, pkg.shellEntrypoint) : "";
      base.push(
        {
          id: "pkg",
          label: t("projects.packageSource"),
          value: pkg?.packageName ? (
            <span className="ops-overview-inline-meta">
              <IqujiTag size="sm" tone="neutral">
                {packageManagerLabels[pkg.provider] ?? pkg.provider}
              </IqujiTag>
              <code className="ops-overview-code">
                {pkg.packageName}
                {pkg.version ? `@${pkg.version}` : ""}
              </code>
            </span>
          ) : (
            <span className="ops-muted">{t("common.notConfigured")}</span>
          ),
        },
        {
          id: "baseImage",
          label: t("projects.baseImage"),
          value: pkg?.baseImage ? (
            <code className="ops-overview-code">{pkg.baseImage}</code>
          ) : (
            <span className="ops-muted">{t("common.notConfigured")}</span>
          ),
        },
        {
          id: "pkgCommand",
          label: t("projects.imageDefaultCommand"),
          value: cmdPreview ? (
            <code className="ops-overview-code">{cmdPreview}</code>
          ) : (
            <span className="ops-muted">{t("common.notConfigured")}</span>
          ),
        },
      );
    }

    return base;
  }, [config, isPackageProvider, mirrorText, provider, providerLabel, secrets, servers, source, t]);

  return (
    <section className="iquji-settings-section" aria-label={t("projects.sourceOverviewTitle")}>
      <header className="iquji-settings-section__header">
        <div>
          <h2 className="ops-label-with-help">
            <span>{t("projects.sourceOverviewTitle")}</span>
            <FieldHelp
              label={t("projects.sourceOverviewTitle")}
              help={t("projects.sourceOverviewDesc")}
            />
          </h2>
        </div>
        <div className="iquji-settings-section__actions">
          <IqujiButton
            compact
            variant="secondary"
            iconStart={<IqujiIcon decorative name="pencil" size={14} />}
            data-ops-guide-open="application.source"
            disabled={disabled}
            onClick={onEdit}
          >
            {t("projects.editSourceConfig")}
          </IqujiButton>
        </div>
      </header>
      {disabled ? (
        <div className="ops-overview-banner-gap">
          <IqujiDiagnosticBanner
            compact
            tone="warning"
            title={t("projects.saveBeforeOtherTabEdit")}
          />
        </div>
      ) : null}
      <div className="iquji-settings-section__rows ops-overview-rows">
        {rows.map((row) => (
          <div className="iquji-settings-row" key={row.id}>
            <div className="iquji-settings-row__copy">
              <span className="iquji-settings-row__label">{row.label}</span>
            </div>
            <div className="iquji-settings-row__control ops-overview-row__value">{row.value}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
