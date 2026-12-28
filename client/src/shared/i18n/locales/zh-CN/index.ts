import { zhCNAssetOverview } from "./asset-overview";
import { zhCNAutomation } from "./automation";
import { zhCNBackup } from "./backup";
import { zhCNCertificateWorkspace } from "./certificate-workspace";
import { zhCNCommon } from "./common";
import { zhCNDeploymentConfig } from "./deployment-config";
import { zhCNDeploymentSource } from "./deployment-source";
import { zhCNDeploymentSwarm } from "./deployment-swarm";
import { zhCNDeployments } from "./deployments";
import { zhCNDomainServers } from "./domain-servers";
import { zhCNEnvironmentOverview } from "./environment-overview";
import { zhCNGatewayDriver } from "./gateway-driver";
import { zhCNHome } from "./home";
import { zhCNMonitoring } from "./monitoring";
import { zhCNMonitoringRebind } from "./monitoring-rebind";
import { zhCNOperations } from "./operations";
import { zhCNPluginInfrastructure } from "./plugin-infrastructure";
import { zhCNPluginProjectNavigation } from "./plugin-project-navigation";
import { zhCNPluginPurpose } from "./plugin-purpose";
import { zhCNPluginPurposeDetail } from "./plugin-purpose-detail";
import { zhCNPluginRuntime } from "./plugin-runtime";
import { zhCNPluginWorkspace } from "./plugin-workspace";
import { zhCNPlugins } from "./plugins";
import { zhCNProjectDeploymentRuntime } from "./project-deployment-runtime";
import { zhCNProjects } from "./projects";
import { zhCNProjectsOverview } from "./projects-overview";
import { zhCNSecrets } from "./secrets";
import { zhCNServers } from "./servers";
import { zhCNSettings } from "./settings";
import { zhCNSharedEnvironment } from "./shared-environment";
import { zhCNSwarm } from "./swarm";
import { zhCNTinySLBWorkspace } from "./tinyslb-workspace";
import { zhCNTunnels } from "./tunnels";
import { zhCNTutorial } from "./tutorial";

export const zhCN = {
  ...zhCNMonitoringRebind,
  ...zhCNEnvironmentOverview,
  ...zhCNPluginPurpose,
  ...zhCNPluginPurposeDetail,
  ...zhCNSharedEnvironment,
  ...zhCNGatewayDriver,
  ...zhCNAssetOverview,
  ...zhCNPluginProjectNavigation,
  ...zhCNPluginInfrastructure,
  ...zhCNDeploymentSource,
  ...zhCNDeploymentSwarm,
  ...zhCNDeploymentConfig,
  ...zhCNDeployments,
  ...zhCNDomainServers,
  ...zhCNTinySLBWorkspace,
  ...zhCNPluginWorkspace,
  ...zhCNPluginRuntime,
  ...zhCNCertificateWorkspace,
  ...zhCNPlugins,
  ...zhCNAutomation,
  ...zhCNBackup,
  ...zhCNCommon,
  ...zhCNProjects,
  ...zhCNProjectDeploymentRuntime,
  ...zhCNProjectsOverview,
  ...zhCNServers,
  ...zhCNSecrets,
  ...zhCNSwarm,
  ...zhCNTunnels,
  ...zhCNTutorial,
  ...zhCNMonitoring,
  ...zhCNHome,
  ...zhCNOperations,
  ...zhCNSettings,
} as const;

export type OpsMessageKey = keyof typeof zhCN;
export type OpsMessageCatalog = Record<OpsMessageKey, string>;
