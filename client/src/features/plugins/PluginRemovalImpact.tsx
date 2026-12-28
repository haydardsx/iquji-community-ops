import type { PluginPackage } from "@/contracts/plugins";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "@/shared/ui/ops-icon";

const counts = [
  ["instances", "ACTIVE"],
  ["runningInstances", "RUNNING"],
  ["environments", "SHARED"],
  ["dependents", "LINKED"],
  ["activeTasks", "PENDING"],
  ["references", "IN USE"],
] as const;

export function PluginRemovalImpact({
  impact,
  removed,
  version,
}: {
  removed?: boolean;
  version: string;
  impact: NonNullable<PluginPackage["removalImpact"]>;
}) {
  const { t } = useI18n();
  return (
    <section className="ops-package-impact">
      <header>
        <h3>
          <span aria-hidden="true">01</span>
          {t("pluginCatalog.impact")}
        </h3>
        <span>{t("pluginCatalog.impactVersion", { version })}</span>
      </header>
      <dl>
        {counts.map(([key, badge]) => (
          <div key={key} data-occupied={impact[key] > 0}>
            <dt>
              {t(`pluginCatalog.impact.${key}`)}
              <span aria-hidden="true">{impact[key] ? badge : "CLEAR"}</span>
            </dt>
            <dd>{impact[key]}</dd>
          </div>
        ))}
      </dl>
      <div className="ops-package-notices">
        <p>
          <OpsIcon decorative name="circle-info" />
          {t("pluginCatalog.impact.retained")}
        </p>
        {!removed && !impact.canRemove ? (
          <p className="ops-package-notices__warning">
            <OpsIcon decorative name="circle-alert" />
            {t("pluginCatalog.impact.blocked")}
          </p>
        ) : null}
      </div>
    </section>
  );
}
