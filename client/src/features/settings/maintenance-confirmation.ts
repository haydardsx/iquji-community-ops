import type { DataMaintenanceAction, DataMaintenancePreview } from "./api";

export type MaintenanceStep = "review" | "confirm";

export function maintenanceReady(action: DataMaintenanceAction, preview: DataMaintenancePreview) {
  return (
    preview.action === action &&
    Boolean(preview.confirmationToken && preview.confirmationPhrase && preview.stateDigest) &&
    Date.parse(preview.expiresAt) > Date.now()
  );
}

/** 确认时再核对一次有效期与短语，避免后台标签页的定时器延迟导致误提交。 */
export function maintenanceRequest(
  action: DataMaintenanceAction,
  step: MaintenanceStep,
  preview: DataMaintenancePreview | null,
  phrase: string,
) {
  if (
    step !== "confirm" ||
    !preview ||
    !maintenanceReady(action, preview) ||
    preview.blockers.length ||
    phrase !== preview.confirmationPhrase
  )
    return null;
  return {
    confirmationToken: preview.confirmationToken,
    stateDigest: preview.stateDigest,
    confirmationPhrase: phrase,
  };
}
