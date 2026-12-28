import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog, IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { PluginPackage } from "@/contracts/plugins";
import { useEntityEditorGuard } from "@/features/domains/use-entity-editor-guard";
import { errorMessage } from "@/shared/api/client";
import { useAutomationScope } from "@/shared/desktop/automation-controls";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { FileSelector } from "@/shared/ui/file-selector";
import { InspectorDrawer } from "@/shared/ui/inspector-drawer";
import { OpsIcon as IqujiIcon, type IqujiIconName } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  changePluginPackage,
  fetchPluginCatalog,
  fetchPluginInstances,
  importPluginPackage,
  pluginQueryKey,
  removePluginPackage,
} from "./api";
import {
  PluginPackageDetail,
  PluginPackageHeading,
  PluginPackageSummary,
} from "./PluginPackageDetail";
import "./plugin-catalog.css";

const builtinPresentation: Record<
  string,
  { icon: IqujiIconName; description: string; name: string }
> = {
  "iquops-tinyslb": {
    icon: "network",
    description: "pluginCatalog.gatewayDescription",
    name: "pluginWorkspace.tinyslb",
  },
  "iquops-frps": {
    icon: "link",
    description: "pluginCatalog.frpsDescription",
    name: "pluginWorkspace.frps",
  },
  "iquops-cert": {
    icon: "shield",
    description: "pluginCatalog.certDescription",
    name: "certificateWorkspace.title",
  },
  "iquops-deploy": {
    icon: "rocket",
    description: "pluginWorkspace.deployDescription",
    name: "pluginWorkspace.deploy",
  },
  "iquops-health": {
    icon: "activity",
    description: "pluginCatalog.healthDescription",
    name: "pluginWorkspace.health",
  },
};

export function PluginSettings() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: [...pluginQueryKey, "catalog"],
    queryFn: fetchPluginCatalog,
    refetchInterval: 5000,
  });
  const instances = useQuery({
    queryKey: [...pluginQueryKey, "instances"],
    queryFn: () => fetchPluginInstances(),
    refetchInterval: 5000,
  });
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [choice, setChoice] = useState<"enable" | "disable" | "remove">("remove");
  const [pending, setPending] = useState<PluginPackage | "import" | null>(null);
  const operation = useConfirmedOperation();
  const guard = useEntityEditorGuard({
    open: pending !== null,
    dirty: pending === "import" && file !== null,
    pending: operation.isPending,
    onClose: () => {
      void operation.cancelPending().then(() => {
        setPending(null);
        setFile(null);
      });
    },
  });
  const packages = catalog.data?.items ?? [];
  useAutomationScope(
    "plugin-packages",
    selectedId,
    "",
    undefined,
    {
      details: {
        run: (id) => {
          const pkg = packages.find((item) => item.id === id);
          if (!pkg) throw Error("AUTOMATION_OBJECT_DELETED");

          setSelectedId(pkg.manifest.id);
          setVersionId(pkg.id);
        },
      },
    },
    { ready: !catalog.isPending },
  );
  const groups = new Map<string, PluginPackage[]>();
  for (const pkg of packages)
    groups.set(pkg.manifest.id, [...(groups.get(pkg.manifest.id) ?? []), pkg]);
  const visible = [...groups.values()].filter(
    ([pkg]) =>
      (kind === "all" || (kind === "builtin") === pkg.builtin) &&
      `${pkg.manifest.name} ${pkg.manifest.id} ${pkg.manifest.capabilities.join(" ")}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const versions = groups.get(selectedId) ?? [];
  const selected = versions.find((pkg) => pkg.id === versionId) ?? versions[0];
  const usage = (packageId: string) =>
    (instances.data?.items ?? []).filter((item) => item.packageId === packageId).length;
  const displayName = (pkg: PluginPackage) => {
    const name = builtinPresentation[pkg.manifest.id]?.name;
    return name ? t(name) : pkg.manifest.name;
  };
  const choiceLabel = t(
    choice === "remove"
      ? "plugins.removePackage"
      : choice === "enable"
        ? "automation.label.plugin_enable_package"
        : "automation.label.plugin_disable_package",
  );
  const confirm = async () => {
    try {
      if (pending === "import" && file) {
        await operation.submit({
          action: "import_plugin_package",
          targetKind: "plugin_package",
          label: t("plugins.import"),
          create: (key) => importPluginPackage(file, key),
        });
      } else if (pending && pending !== "import") {
        await operation.submit({
          action: `${choice}_plugin_package`,
          targetKind: "plugin_package",
          targetId: pending.id,
          label: choiceLabel,
          create: (key) =>
            choice === "remove"
              ? removePluginPackage(pending.id, key)
              : changePluginPackage(pending.id, choice, key),
        });
      } else return;
      setPending(null);
      setFile(null);
      await queryClient.invalidateQueries({ queryKey: pluginQueryKey });
    } catch {
      /* 操作会话保留失败状态与幂等重试标识。 */
    }
  };
  return (
    <IqujiSettingsContent
      className="ops-plugin-catalog"
      title={t("pluginCatalog.title")}
      description={t("pluginCatalog.description")}
      actions={
        <IqujiButton
          compact
          data-ops-guide-action="plugin.import"
          iconStart={<IqujiIcon decorative name="plus" />}
          onClick={() => {
            operation.reset();
            setPending("import");
          }}
        >
          {t("plugins.import")}
        </IqujiButton>
      }
    >
      <div className="ops-plugin-catalog-toolbar" data-ops-guide-action="plugin.packages">
        <IqujiInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t("pluginCatalog.search")}
          placeholder={t("pluginCatalog.search")}
        />
        <IqujiSelect
          value={kind}
          aria-label={t("pluginCatalog.all")}
          onValueChange={(value) => setKind(value ?? "all")}
          options={[
            { value: "all", label: t("pluginCatalog.all") },
            { value: "builtin", label: t("plugins.builtin") },
            { value: "external", label: t("pluginCatalog.external") },
          ]}
        />
      </div>
      {catalog.error || instances.error ? (
        <>
          <RequestErrorNotice
            title={t("common.opFailed")}
            message={errorMessage(catalog.error ?? instances.error, t)}
          />
          <IqujiButton
            compact
            variant="secondary"
            onClick={() => {
              void catalog.refetch();
              void instances.refetch();
            }}
          >
            {t("common.retry")}
          </IqujiButton>
        </>
      ) : null}
      {catalog.isPending ? (
        <IqujiLoadingState label={t("common.loading")} />
      ) : visible.length ? (
        <div className="ops-plugin-catalog-grid">
          {visible.map(([pkg, ...otherVersions]) => {
            const presentation = builtinPresentation[pkg.manifest.id];
            return (
              <article
                className="ops-plugin-catalog-card"
                key={pkg.manifest.id}
                data-ops-guide-object={pkg.id}
              >
                <span className="ops-plugin-catalog-card__heading">
                  <span className="ops-plugin-catalog-card__icon">
                    <IqujiIcon decorative name={presentation?.icon ?? "boxes"} size={22} />
                  </span>
                  <span className="ops-plugin-catalog-card__name">
                    <IqujiButton
                      variant="ghost"
                      className="ops-plugin-catalog-card__open"
                      onClick={() => {
                        setSelectedId(pkg.manifest.id);
                        setVersionId(pkg.id);
                      }}
                    >
                      <strong>{displayName(pkg)}</strong>
                    </IqujiButton>
                    <small>
                      <RecordSnippet
                        inline
                        value={pkg.manifest.id}
                        label={t("pluginCatalog.identity")}
                      />
                    </small>
                  </span>
                </span>
                <span className="ops-plugin-catalog-card__description">
                  {t(presentation?.description ?? "pluginCatalog.externalDescription")}
                </span>
                <span className="ops-plugin-catalog-card__footer">
                  <IqujiBadge tone="neutral">
                    {pkg.choice
                      ? `${t(
                          pkg.choice === "removed"
                            ? "pluginWorkspace.removed"
                            : "pluginWorkspace.disabled",
                        )} · `
                      : null}
                    {pkg.builtin ? t("plugins.builtin") : t("pluginCatalog.external")}
                  </IqujiBadge>
                  <span>
                    {pkg.manifest.version}
                    {otherVersions.length ? ` +${otherVersions.length}` : ""}
                  </span>
                  <span>
                    {t("pluginCatalog.instances", {
                      count: [pkg, ...otherVersions].reduce(
                        (count, version) =>
                          count + (version.removalImpact?.instances ?? usage(version.id)),
                        0,
                      ),
                    })}
                  </span>
                </span>
              </article>
            );
          })}
        </div>
      ) : (
        <IqujiEmptyState title={t("pluginCatalog.empty")} body={t("pluginCatalog.emptyBody")} />
      )}
      <InspectorDrawer
        className="ops-package-detail"
        actionBarLayout="full"
        open={Boolean(selected)}
        title={
          selected ? (
            <PluginPackageHeading pkg={selected} name={displayName(selected)} />
          ) : (
            t("pluginCatalog.details")
          )
        }
        headerMeta={
          selected ? (
            <IqujiSelect
              aria-label={t("pluginCatalog.versions")}
              value={selected.id}
              options={versions.map((pkg) => ({ label: pkg.manifest.version, value: pkg.id }))}
              onValueChange={(value) => setVersionId(value ?? "")}
            />
          ) : null
        }
        onClose={() => setSelectedId("")}
        footer={
          selected ? (
            <div className="ops-package-footer">
              <PluginPackageSummary pkg={selected} />
              <div className="ops-package-footer__actions">
                <IqujiButton
                  variant="secondary"
                  iconStart={
                    <IqujiIcon decorative name={selected.choice ? "play" : "square"} size={14} />
                  }
                  data-ops-guide-action={
                    selected.choice ? "plugin.enable-package" : "plugin.disable-package"
                  }
                  data-ops-guide-choice={selected.id}
                  disabled={
                    catalog.isError ||
                    operation.isPending ||
                    instances.isPending ||
                    instances.isError ||
                    (!selected.choice &&
                      (selected.removalImpact
                        ? !selected.removalImpact.canDisable
                        : instances.data?.items.some(
                            (item) => item.packageId === selected.id && item.status !== "stopped",
                          )))
                  }
                  onClick={() => {
                    operation.reset();
                    setChoice(selected.choice ? "enable" : "disable");
                    setPending(selected);
                  }}
                >
                  {t(
                    selected.choice
                      ? "automation.label.plugin_enable_package"
                      : "automation.label.plugin_disable_package",
                  )}
                </IqujiButton>
                {selected.choice !== "removed" && (
                  <IqujiButton
                    variant="danger"
                    iconStart={<IqujiIcon decorative name="trash" size={14} />}
                    data-ops-guide-action="plugin.remove-package"
                    data-ops-guide-package={selected.id}
                    disabled={
                      catalog.isError ||
                      operation.isPending ||
                      instances.isPending ||
                      instances.isError ||
                      (selected.removalImpact
                        ? !selected.removalImpact.canRemove
                        : usage(selected.id) > 0)
                    }
                    onClick={() => {
                      operation.reset();
                      setChoice("remove");
                      setPending(selected);
                    }}
                  >
                    {t("plugins.removePackage")}
                  </IqujiButton>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? <PluginPackageDetail pkg={selected} usage={usage(selected.id)} /> : null}
      </InspectorDrawer>
      <IqujiConfirmDialog
        open={pending !== null}
        title={pending === "import" ? t("plugins.import") : choiceLabel}
        description={t(
          pending === "import"
            ? "pluginCatalog.importDescription"
            : choice === "enable"
              ? "automation.effect.plugin_enable_package"
              : choice === "disable"
                ? "automation.effect.plugin_disable_package"
                : "pluginCatalog.removeDescription",
        )}
        confirmLabel={t("common.confirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={operation.isPending}
        confirmDisabled={pending === "import" && !file}
        onOpenChange={(open) => {
          if (!open) guard.close();
        }}
        onConfirm={() => void confirm()}
      >
        {pending === "import" ? (
          <div data-ops-guide-field="plugin.package">
            <FileSelector
              file={file}
              onFileChange={setFile}
              accept=".zip,application/zip"
              ariaLabel={t("plugins.packageFile")}
            />
          </div>
        ) : pending ? (
          <p>
            {displayName(pending)} · {pending.manifest.version}
          </p>
        ) : null}
      </IqujiConfirmDialog>
      {guard.confirmation}
    </IqujiSettingsContent>
  );
}
