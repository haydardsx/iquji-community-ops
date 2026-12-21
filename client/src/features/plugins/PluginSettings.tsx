import {
  IqujiBadge,
  IqujiButton,
  IqujiEmptyState,
  IqujiInput,
  IqujiLoadingState,
  IqujiSelect,
} from "@iquji-community/web-component";
import { IqujiConfirmDialog, IqujiSettingsContent } from "@iquji-community/web-component/patterns";
import { IqujiIcon, type IqujiIconName } from "@iquji-community/web-icons";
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
import { RequestErrorNotice } from "@/shared/ui/request-error-notice";
import {
  fetchPluginInstances,
  fetchPluginPackages,
  importPluginPackage,
  pluginQueryKey,
  removePluginPackage,
} from "./api";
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
    queryKey: [...pluginQueryKey, "packages"],
    queryFn: fetchPluginPackages,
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
          if (pkg.builtin) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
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
          action: "remove_plugin_package",
          targetKind: "plugin_package",
          targetId: pending.id,
          label: t("plugins.removePackage"),
          create: (key) => removePluginPackage(pending.id, key),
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
                <IqujiButton
                  variant="ghost"
                  className="ops-plugin-catalog-card__open"
                  onClick={() => {
                    setSelectedId(pkg.manifest.id);
                    setVersionId(pkg.id);
                  }}
                >
                  <span className="ops-plugin-catalog-card__heading">
                    <span className="ops-plugin-catalog-card__icon">
                      <IqujiIcon decorative name={presentation?.icon ?? "boxes"} size={22} />
                    </span>
                    <span className="ops-plugin-catalog-card__name">
                      <strong>{displayName(pkg)}</strong>
                      <small>{pkg.manifest.id}</small>
                    </span>
                  </span>
                  <span className="ops-plugin-catalog-card__description">
                    {t(presentation?.description ?? "pluginCatalog.externalDescription")}
                  </span>
                  <span className="ops-plugin-catalog-card__footer">
                    <IqujiBadge tone="neutral">
                      {pkg.builtin ? t("plugins.builtin") : t("pluginCatalog.external")}
                    </IqujiBadge>
                    <span>
                      {pkg.manifest.version}
                      {otherVersions.length ? ` +${otherVersions.length}` : ""}
                    </span>
                    <span>
                      {t("pluginCatalog.instances", {
                        count: (instances.data?.items ?? []).filter(
                          (item) => item.pluginId === pkg.manifest.id,
                        ).length,
                      })}
                    </span>
                  </span>
                </IqujiButton>
              </article>
            );
          })}
        </div>
      ) : (
        <IqujiEmptyState title={t("pluginCatalog.empty")} body={t("pluginCatalog.emptyBody")} />
      )}
      <InspectorDrawer
        open={Boolean(selected)}
        title={selected ? displayName(selected) : t("pluginCatalog.details")}
        onClose={() => setSelectedId("")}
        description={selected?.manifest.id}
        footer={
          selected && !selected.builtin ? (
            <IqujiButton
              variant="danger"
              data-ops-guide-action="plugin.remove-package"
              data-ops-guide-package={selected.id}
              disabled={instances.isPending || instances.isError || usage(selected.id) > 0}
              onClick={() => {
                operation.reset();
                setPending(selected);
              }}
            >
              {t("plugins.removePackage")}
            </IqujiButton>
          ) : null
        }
      >
        {selected ? (
          <div className="ops-stack">
            <IqujiSelect
              aria-label={t("pluginCatalog.versions")}
              value={selected.id}
              options={versions.map((pkg) => ({ label: pkg.manifest.version, value: pkg.id }))}
              onValueChange={(value) => setVersionId(value ?? "")}
            />
            <dl className="ops-plugin-facts">
              <dt>{t("pluginCatalog.protocol")}</dt>
              <dd>{selected.manifest.protocolVersion}</dd>
              <dt>{t("pluginCatalog.digest")}</dt>
              <dd>
                <code>{selected.digest || "—"}</code>
              </dd>
            </dl>
            {(
              [
                ["pluginCatalog.capabilities", selected.manifest.capabilities],
                ["pluginCatalog.permissions", selected.manifest.permissions],
                [
                  "pluginCatalog.dependencies",
                  selected.manifest.dependencies.map((item) => `${item.id} ${item.version}`),
                ],
              ] as const
            ).map(([label, values]) => (
              <section className="ops-plugin-detail-section" key={label}>
                <h3>{t(label)}</h3>
                <div className="ops-plugin-token-list">
                  {values.length ? (
                    values.map((value) => (
                      <IqujiBadge key={value} tone="neutral">
                        {value}
                      </IqujiBadge>
                    ))
                  ) : (
                    <span className="ops-muted">{t("plugins.none")}</span>
                  )}
                </div>
              </section>
            ))}
            {usage(selected.id) ? (
              <p className="ops-muted">{t("pluginCatalog.inUse", { count: usage(selected.id) })}</p>
            ) : null}
          </div>
        ) : null}
      </InspectorDrawer>
      <IqujiConfirmDialog
        open={pending !== null}
        title={pending === "import" ? t("plugins.import") : t("plugins.removePackage")}
        description={t(
          pending === "import"
            ? "pluginCatalog.importDescription"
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
