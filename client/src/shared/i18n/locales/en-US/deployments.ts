export const enUSDeployments = {
  "deployments.pluginUnavailable": "Deployment plugin unavailable",
  "deployments.connectionUnavailable": "Server connection unavailable",
  "deployments.clusterMismatch": "Outside the deployment cluster",
  "deployments.pluginRole": "Deployment role",
  "deployments.pluginRoleHint":
    "The build role manages Jenkins on this server for Git builds and artifact delivery.",
  "deployments.roleRuntime": "Runtime orchestration",
  "deployments.roleBuild": "Runtime orchestration and Jenkins builds",

  "deployments.deleteTitle": "Delete deployment",
  "deployments.deleteDesc":
    "Uninstall remote services before deleting this deployment. The application asset is retained.",
  "deployments.unavailable": "The requested application or deployment is unavailable",
  "deployments.title": "Deployments",
  "deployments.create": "Create deployment",
  "deployments.rename": "Rename deployment",
  "deployments.name": "Deployment name",
  "deployments.independent":
    "Each deployment has its own source, build, runtime configuration and release state.",
  "deployments.chooseProject": "Select a project",
  "deployments.empty": "No deployments yet",
  "deployments.assetDescription":
    "Applications are project assets. Configure and release independent environments in the deployment plugin.",
  "deployments.manage": "Manage deployments",
  "deployments.open": "Open deployment",
  "deployments.deleteAsset":
    "Remove the application’s deployments before deleting its metadata. Running resources are never deleted automatically.",
  "templateInstall.dependencies": "Plugin combination",
  "templateInstall.dependenciesUnavailable":
    "Unable to load plugin dependencies or installed instances",
  "templateInstall.assignRolesFirst":
    "Assign the required server roles to review all plugin dependencies and permissions.",
  "templateInstall.dependencyConflict": "Plugin dependency conflict",
  "templateInstall.dependencyOrigin.direct": "Template declaration",
  "templateInstall.dependencyOrigin.indirect": "Indirect dependency",
  "templateInstall.dependencyOrigin.automatic": "Required for deployment",
  "templateInstall.reuseInstance": "Reuse installed instance",
  "templateInstall.reuseInstanceHint":
    "These are the actual configuration and granted permissions on this server. Installing the template will not modify this instance.",
  "templateInstall.noGrantedPermissions": "No action permissions granted",
  "templateInstall.viewInstalledConfiguration": "View current configuration and resource grants",
  "templateInstall.existingInstanceConflict":
    "The installed instance does not meet this template’s requirements. Update its configuration, permissions or version on the plugin page first.",
  "templateInstall.requiredBuildRole":
    "This node requires Jenkins build capabilities. When build and runtime use the same server, they share one instance.",
  "templateInstall.dependenciesHint":
    "Select plugins and server roles. Versions are pinned; bind servers and secrets during installation.",
  "templateInstall.role": "Server role",
  "templateInstall.runtime": "Runtime manager",
  "templateInstall.gateway": "Gateway server",
  "templateInstall.build": "Build server",
  "templateInstall.install": "Install",
  "templateInstall.title": "Install {name}",
  "templateInstall.description":
    "Create an independent deployment, prepare plugins and runtime configuration, then release.",
  "templateInstall.sourceSecret": "Git credential (optional)",
  "templateInstall.confirm": "Confirm and deploy",
  "templateInstall.roles": "Assign server roles",
  "templateInstall.slot": "Runtime slot · {name}",
  "templateInstall.secrets": "Bind secrets",
  "templateInstall.resume": "Resume failed operation (optional)",
  "templateInstall.resumeHint":
    "Enter the failed operation ID to retain its deployment and installed instances.",
  "templateInstall.review": "Review installation",
  "templateInstall.reuse": "Reuse",
  "templateInstall.reviewHint":
    "Completed steps remain on failure. Preview again after changing configuration.",
} as const;
