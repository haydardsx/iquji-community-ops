import { IqujiDiagnosticBanner } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import type { BackupDependency } from "./api";
import { formatDependencySummary, formatDiagnosticCodes } from "./backup-maintenance-format";

/** 统一渲染预检返回的阻断与警告横幅 */
export function BackupDiagnosticBanners({
  blockers,
  warnings,
}: {
  blockers: string[];
  warnings: string[];
}) {
  const { t } = useI18n();
  const blockerMessages = formatDiagnosticCodes(blockers, t);
  const warningMessages = formatDiagnosticCodes(warnings, t);

  if (blockerMessages.length === 0 && warningMessages.length === 0) return null;

  return (
    <>
      {blockerMessages.map((msg) => (
        <IqujiDiagnosticBanner compact key={msg} title={msg} tone="danger" />
      ))}
      {warningMessages.map((msg) => (
        <IqujiDiagnosticBanner compact key={msg} title={msg} tone="warning" />
      ))}
    </>
  );
}

/** 展示备份格式及当前步骤适用的限制。 */
export function BackupSpecs({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="ops-backup-specs">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 依赖补齐说明平整列表 */
export function BackupDependencyList({
  dependencies,
  title,
}: {
  dependencies: readonly BackupDependency[];
  title: string;
}) {
  const { t } = useI18n();
  if (dependencies.length === 0) return null;

  return (
    <div className="ops-backup-dependencies">
      <h3>{title}</h3>
      <ul className="ops-flat-list">
        {dependencies.map((dep) => (
          <li
            className="ops-flat-row ops-text-body"
            key={`${dep.requiredByScope}-${dep.scope}-${dep.resource.kind}-${dep.resource.id}-${dep.reason}`}
          >
            <span>{formatDependencySummary(dep, t)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
