import { IqujiProgressBar } from "@iquji-community/web-component";
import { formatPercent, getResourceTone } from "../monitoring-utils";

export function ResourceUsage({ label, value }: { label: string; value?: number | null }) {
  if (value == null || !Number.isFinite(value)) {
    return <span className="ops-muted">{label} —</span>;
  }
  return (
    <IqujiProgressBar
      label={label}
      value={value}
      showValue
      formatValue={formatPercent}
      tone={getResourceTone(value)}
    />
  );
}
