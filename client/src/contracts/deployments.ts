import type { Application, ApplicationDeploymentConfig } from "./types";

export type Deployment = Application & {
  deploymentId: string;
  applicationId: string;
  applicationName?: string;
};

export type DeploymentInput = {
  applicationId: string;
  name: string;
  config?: ApplicationDeploymentConfig;
};
