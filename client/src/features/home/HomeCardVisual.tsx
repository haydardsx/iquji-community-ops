import { IqujiProgressBar } from "@iquji-community/web-component";
import { useI18n } from "@/shared/i18n";
import type { HomeCardVisual } from "./home-card-types";

export function HomeCardVisualView({ visual }: { visual: HomeCardVisual }) {
  const { t } = useI18n();
  if (visual.kind === "progress") {
    return (
      <IqujiProgressBar
        className="ops-home-card__visual"
        value={visual.value}
        max={visual.max}
        label={visual.label || t("home.chartProgress")}
        showValue
      />
    );
  }

  const points = visual.points;
  if (!points.length) return null;
  const label = visual.label || t(visual.kind === "bars" ? "home.chartBars" : "home.chartTrend");
  const max = visual.kind === "bars" ? (visual.max ?? Math.max(...points)) : Math.max(...points);
  const min = visual.kind === "sparkline" ? Math.min(...points) : 0;
  const width = 180;
  const height = 32;
  const samples = points.map((point, index) => ({
    // 样本槽对应序列位置，同一数值可以重复出现。
    slot: index + 1,
    x: (index / Math.max(1, points.length - 1)) * width,
    ratio:
      max === min
        ? visual.kind === "sparkline"
          ? 0.5
          : 0
        : Math.min(1, (point - min) / (max - min)),
  }));
  return (
    <div
      className="ops-home-card__visual"
      role="img"
      aria-label={`${label} · ${points.join(", ")}`}
    >
      <span>{label}</span>
      {visual.kind === "sparkline" ? (
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={samples.map(({ x, ratio }) => `${x},${height * (1 - ratio)}`).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <div className="ops-home-card__bars" aria-hidden="true">
          {samples.map(({ slot, ratio }) => (
            <span key={slot} style={{ height: `${ratio * 100}%` }} />
          ))}
        </div>
      )}
    </div>
  );
}
