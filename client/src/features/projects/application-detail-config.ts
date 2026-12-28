import type { ApplicationDeploymentConfig } from "@/contracts/types";

export function applicationDetailConfig(
  applicationId: string,
  configs: ApplicationDeploymentConfig[] | undefined,
): ApplicationDeploymentConfig {
  const saved = configs?.find((item) => item.applicationId === applicationId);
  if (!saved) return {};
  if (
    saved.deploymentManagerServerId &&
    !saved.services?.some((item) => item.serverId === saved.deploymentManagerServerId)
  ) {
    return { ...saved, deploymentManagerServerId: "" };
  }
  return saved;
}
