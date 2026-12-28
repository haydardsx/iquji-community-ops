import type { PluginPackage } from "@/contracts/plugins";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";
import { RecordSnippet } from "@/shared/ui/record-snippet";
import { PluginRemovalImpact } from "./PluginRemovalImpact";
import "./plugin-package-detail.css";

export function PluginPackageHeading({ pkg, name }: { pkg: PluginPackage; name: string }) {
  const { t } = useI18n();
  return (
    <span className="ops-package-heading">
      <span className="ops-package-heading__icon">
        <OpsIcon decorative name="boxes" size={20} />
      </span>
      <span className="ops-package-heading__text">
        <span className="ops-package-heading__title">
          {name}
          <span className="ops-package-heading__badge">{pkg.builtin ? "BUILTIN" : "EXTERNAL"}</span>
        </span>
        <span className="ops-package-heading__sub">
          {pkg.manifest.id} ·{" "}
          {t("pluginCatalog.protocolLabel", { version: pkg.manifest.protocolVersion })}
        </span>
      </span>
    </span>
  );
}

export function PluginPackageSummary({ pkg }: { pkg: PluginPackage }) {
  const { t } = useI18n();
  const count = pkg.removalImpact?.runningInstances;
  return (
    <span className="ops-package-footer__summary">
      <span>{t("pluginCatalog.selectedVersion", { version: pkg.manifest.version })}</span>
      {count ? <span>· {t("pluginCatalog.unstopped", { count })}</span> : null}
    </span>
  );
}

export function PluginPackageDetail({ pkg, usage }: { pkg: PluginPackage; usage: number }) {
  const { t } = useI18n();
  const { manifest, digest, removalImpact } = pkg;
  return (
    <div className="ops-package-body">
      <dl className="ops-package-meta" aria-label={t("pluginCatalog.packageInfo")}>
        <div>
          <dt>{t("pluginCatalog.identity")}</dt>
          <dd>
            <RecordSnippet
              inline
              alwaysCopy
              value={manifest.id}
              label={t("pluginCatalog.identity")}
            />
          </dd>
        </div>
        <div>
          <dt>{t("pluginCatalog.protocol")}</dt>
          <dd>{manifest.protocolVersion}</dd>
        </div>
        <div>
          <dt>{t("pluginCatalog.digest")}</dt>
          <dd>
            <RecordSnippet inline value={digest} label={t("pluginCatalog.digest")} />
          </dd>
        </div>
      </dl>
      {removalImpact ? (
        <PluginRemovalImpact
          removed={pkg.choice === "removed"}
          impact={removalImpact}
          version={manifest.version}
        />
      ) : usage ? (
        <p className="ops-muted">{t("pluginCatalog.inUse", { count: usage })}</p>
      ) : null}
      <div className="ops-package-declarations">
        {(["capabilities", "permissions", "dependencies"] as const).map((kind) => {
          const values = manifest[kind];
          if (kind === "dependencies" && !values.length) return null;
          return (
            <section key={kind} data-kind={kind}>
              <header>
                <h3>{t(`pluginCatalog.${kind}`)}</h3>
                <span>{t("pluginCatalog.itemCount", { count: values.length })}</span>
              </header>
              {values.length ? (
                <ul>
                  {values.map((item) => (
                    <li key={typeof item === "string" ? item : item.id}>
                      {typeof item === "string" ? (
                        item
                      ) : (
                        <>
                          <RecordSnippet
                            inline
                            value={item.id}
                            label={t("pluginCatalog.identity")}
                          />
                          <span>{item.version}</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="ops-muted">{t("plugins.none")}</span>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
