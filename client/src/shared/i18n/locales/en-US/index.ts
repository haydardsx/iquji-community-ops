import type { OpsMessageCatalog } from "../zh-CN";
import { enUSAssetOverview } from "./asset-overview";
import { enUSAutomation } from "./automation";
import { enUSBackup } from "./backup";
import { enUSCertificateWorkspace } from "./certificate-workspace";
import { enUSCommon } from "./common";
import { enUSDeployments } from "./deployments";
import { enUSEnvironmentOverview } from "./environment-overview";
import { enUSGatewayDriver } from "./gateway-driver";
import { enUSMonitoring } from "./monitoring";
import { enUSHome } from "./home";
import { enUSMonitoringRebind } from "./monitoring-rebind";
import { enUSOperations } from "./operations";
import { enUSPluginInfrastructure } from "./plugin-infrastructure";
import { enUSPluginProjectNavigation } from "./plugin-project-navigation";
import { enUSPluginPurpose } from "./plugin-purpose";
import { enUSPluginPurposeDetail } from "./plugin-purpose-detail";
import { enUSPluginRuntime } from "./plugin-runtime";
import { enUSPluginWorkspace } from "./plugin-workspace";
import { enUSPlugins } from "./plugins";
import { enUSProjects } from "./projects";
import { enUSProjectsOverview } from "./projects-overview";
import { enUSSecrets } from "./secrets";
import { enUSServers } from "./servers";
import { enUSSettings } from "./settings";
import { enUSSharedEnvironment } from "./shared-environment";
import { enUSSwarm } from "./swarm";
import { enUSTinySLBWorkspace } from "./tinyslb-workspace";
import { enUSTunnels } from "./tunnels";
import { enUSTutorial } from "./tutorial";

export const enUS: OpsMessageCatalog = {
  ...enUSMonitoringRebind,
  ...enUSEnvironmentOverview,
  ...enUSPluginPurpose,
  ...enUSPluginPurposeDetail,
  ...enUSSharedEnvironment,
  ...enUSGatewayDriver,
  ...enUSAssetOverview,
  ...enUSPluginInfrastructure,
  ...enUSPluginProjectNavigation,
  ...enUSDeployments,
  ...enUSTinySLBWorkspace,
  ...enUSPluginWorkspace,
  ...enUSPluginRuntime,
  ...enUSCertificateWorkspace,
  ...enUSPlugins,
  ...enUSAutomation,
  ...enUSBackup,
  ...enUSCommon,
  ...enUSProjects,
  ...enUSProjectsOverview,
  ...enUSServers,
  ...enUSSecrets,
  ...enUSSwarm,
  ...enUSTunnels,
  ...enUSTutorial,
  ...enUSMonitoring,
  ...enUSHome,
  ...enUSOperations,
  ...enUSSettings,
};
