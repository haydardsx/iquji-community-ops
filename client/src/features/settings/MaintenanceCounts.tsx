import { useI18n } from "@/shared/i18n";
import { formatRecordCountLabel, nonZeroCountEntries } from "./backup-maintenance-format";
import "./maintenance-counts.css";

type MaintenanceCountsProps = {
  counts: Record<string, number>;
  title: string;
  emptyLabel: string | null;
  hint?: string;
  kind?: "clear" | "keep";
  reset?: boolean;
};

function entryDescription(key: string, kind: MaintenanceCountsProps["kind"]) {
  if (kind === "clear") {
    if (key === "operationLogs") return "maintenance.operationLogDesc";
    if (key === "runtimeLogs") return "maintenance.runtimeLogDesc";
  }
  if (kind === "keep" && key === "projects") return "maintenance.builtinProjectDesc";
}

/** 导出统计默认中性展示，只有维护预检才强调单项清除或保留数量。 */
export function MaintenanceCounts({
  counts,
  title,
  emptyLabel,
  hint,
  kind,
  reset = false,
}: MaintenanceCountsProps) {
  const { t, locale } = useI18n();
  const entries = nonZeroCountEntries(counts);
  if (!entries.length && emptyLabel === null) return null;
  const highlight = entries.length === 1 && kind === (reset ? "keep" : "clear");
  const badge = reset && kind === "clear" ? "maintenance.dataKinds" : "maintenance.countKinds";

  return (
    <section className="ops-maintenance-counts" data-kind={kind}>
      <header>
        <h3>
          {title}
          <span>{t(badge, { count: entries.length })}</span>
        </h3>
        {entries.length > 0 && hint && <span>{hint}</span>}
      </header>
      {entries.length === 0 ? (
        <p className="ops-muted">{emptyLabel}</p>
      ) : (
        <dl data-highlight={highlight || undefined}>
          {entries.map(([key, count]) => {
            const description = highlight && entryDescription(key, kind);
            return (
              <div key={key}>
                <dt>
                  {formatRecordCountLabel(key, t)}
                  {description && <small>{t(description)}</small>}
                </dt>
                <dd>
                  {count.toLocaleString(locale)}
                  {highlight && locale === "zh-CN" && (
                    <small>
                      {t(kind === "clear" ? "maintenance.records" : "maintenance.items")}
                    </small>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
