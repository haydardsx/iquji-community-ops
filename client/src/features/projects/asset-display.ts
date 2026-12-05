import type { OpsMessageKey } from "@/shared/i18n";

export function assetDate(value: string | undefined, locale: string) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date)
    : "—";
}

export function assetDeploymentStatus(status: string | undefined): {
  label: OpsMessageKey;
  tone: "success" | "danger" | "warning" | "info" | "neutral";
} {
  const entries = {
    running: { label: "assetOverview.status.running", tone: "success" },
    stopped: { label: "assetOverview.status.stopped", tone: "neutral" },
    failed: { label: "assetOverview.status.failed", tone: "danger" },
    degraded: { label: "assetOverview.status.degraded", tone: "warning" },
    deploying: { label: "assetOverview.status.deploying", tone: "info" },
    not_deployed: { label: "assetOverview.status.not_deployed", tone: "neutral" },
  } as const;
  return (
    entries[status as keyof typeof entries] ?? {
      label: "assetOverview.status.unknown",
      tone: "neutral",
    }
  );
}

export function assetDeploymentSource(source: string | undefined): OpsMessageKey {
  return source === "git" || source === "image" || source === "package"
    ? `assetOverview.source.${source}`
    : "assetOverview.source.unknown";
}
