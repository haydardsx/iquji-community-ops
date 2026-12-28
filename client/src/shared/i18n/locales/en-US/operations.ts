export const enUSOperations = {
  "operations.error.RELEASE_VERSION_INVALID":
    "Current version is invalid. Use an official installer.",
  "operations.error.RELEASE_CHECK_UNAVAILABLE":
    "Cannot reach GitHub. Check your connection or proxy and try again.",
  "operations.error.RELEASE_CHECK_RATE_LIMITED": "GitHub rate limit reached. Try again later.",
  "operations.error.RELEASE_RESPONSE_INVALID":
    "Release information is unavailable. Try again later.",

  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_LOCK_BUSY":
    "The original adoption recovery still holds the maintenance lock. Wait for recovery and review its task logs before retrying.",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_BUDGET_EXCEEDED":
    "Recovery exceeded the two-minute maintenance budget. Review task logs and verify the final recovery result and gateway availability.",
  "operations.error.DOMAIN_ASSET_MANAGED_IDENTITY_READ_ONLY":
    "The managed gateway identity cannot be changed.",
  "operations.error.GATEWAY_NOT_INSTALLED":
    "This server has no registered gateway plugin instance. Install or adopt a gateway first.",
  "operations.error.GATEWAY_INSTANCE_UNAVAILABLE":
    "The gateway plugin instance is unavailable. Check its status, health and shared environment.",
  "operations.error.GATEWAY_CAPABILITY_NOT_IMPLEMENTED":
    "The current gateway provider does not support the required capability. Select a provider that supports it.",
  "operations.error.JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED":
    "New Jenkins access entries must use the gateway plugin instance on this server.",
  "operations.error.GATEWAY_INSTANCE_CHANGED":
    "The gateway plugin instance changed. Check the current instance and confirm again.",

  "operations.error.FRP_GATEWAY_SERVER_NOT_FOUND":
    "The selected gateway server no longer exists. Choose another gateway.",
  "operations.error.FRPS_CONTAINER_REPLACE_FAILED":
    "Could not replace the FRPS container. Check its state on the server.",
  "operations.error.FRPS_CONTAINER_ACTIVATION_FAILED":
    "Could not start the FRPS container. Check for port conflicts.",
  "operations.error.FRPS_CONTAINER_NOT_READY":
    "The FRPS container is not ready. Check the instance status.",
  "operations.error.FRPS_CONTAINER_DEACTIVATION_FAILED":
    "Could not stop the FRPS container. Check the tunnel and container status.",
  "operations.error.FRPS_CONTAINER_CONFLICT":
    "Multiple FRPS containers were found. Check the target server.",
  "operations.error.FRPS_CONTAINER_PROBE_FAILED":
    "Could not read the FRPS container status. Check Docker and retry.",
  "operations.error.FRPS_CONTAINER_STATE_UNSUPPORTED":
    "The current FRPS container state does not allow this action.",
  "operations.error.FRPS_CONTAINER_OWNERSHIP_MISMATCH":
    "A container with this name does not belong to this FRPS instance. Check the server.",
  "operations.error.FRPS_CONTAINER_CREATE_FAILED":
    "Could not create the FRPS container. Check Docker and port availability.",
  "operations.error.FRPS_CONTAINER_POST_INSTALL_PROBE_FAILED":
    "Could not verify the FRPS container after installation. Check the instance again.",
  "operations.error.FRPS_CONTAINER_REMOVE_FAILED":
    "Could not remove the FRPS container. Check the instance status.",
  "operations.error.FRP_GATEWAY_CERTIFICATE_NOT_READY":
    "The HTTPS certificate is not valid or does not include the selected gateway. Complete issuance and distribution in the certificate plugin.",
  "operations.error.FRP_GATEWAY_CERTIFICATE_MISMATCH":
    "The certificate served by the gateway does not match the bound certificate. Review certificate distribution.",
  "operations.error.DOMAIN_CERTIFICATE_BINDING_CHANGED":
    "The domain certificate binding changed. Refresh the domain and choose again.",
  "operations.error.DOMAIN_CERTIFICATE_BINDING_REQUIRED":
    "Refresh the domain before binding its certificate.",
  "operations.error.DOMAIN_CERTIFICATE_NOT_READY":
    "The certificate has not been issued successfully or has expired. Complete issuance first.",
  "operations.error.FRP_DEPENDENCY_TARGET_CHANGED":
    "The tunnel dependency target changed. Review the server and instance before submitting again.",
  "operations.error.FRP_DEPENDENCY_PREPARATION_FAILED":
    "Tunnel instance preparation failed. Completed resources were kept; review the instance and retry.",
  "operations.error.PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT":
    "The shared environment version does not meet the plugin requirements. Review its version and consumers under Dependencies & maintenance. No automatic upgrade was performed.",
  "operations.error.PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID":
    "The plugin shared environment requirements are invalid. Check the capability names and version ranges in the package.",
  "operations.error.DOCKER_UNINSTALL_BLOCKED_PLUGIN":
    "Plugin instances still use the container runtime. Review their resource references under Servers & instances.",
  "operations.error.DOCKER_UNINSTALL_BLOCKED_REMOTE_RESOURCES":
    "Containers, services or volumes remain on the server. Review the existing resources before removing Docker.",
  "operations.error.DOCKER_UNINSTALL_REMOTE_USAGE_UNVERIFIED":
    "Container runtime usage could not be verified, so removal was stopped. Check the connection and probe the server again.",
  "operations.error.PLUGIN_DRIVER_CONFIGURATION_REQUIRED":
    "The plugin instance is installed but its driver is not ready. Complete configuration in its driver details under Servers & instances.",

  "operations.error.PLUGIN_UPLOAD_TOOL_UNAVAILABLE":
    "The server needs gzip and sha256sum to safely transfer and verify the plugin. Install these tools, then retry installation.",
  "operations.error.PLUGIN_BINARY_COMPRESSION_FAILED":
    "The plugin installation file could not be compressed. Please retry.",
  "operations.error.PLUGIN_INSTALL_RETRY_CONFIG_CHANGED":
    "Retry installation with the original version, configuration and permissions. Refresh the instance and confirm again.",
  "operations.error.SWARM_UNINSTALL_BLOCKED_DEPLOYMENT":
    "Gateway routes, deployed workloads or retained release generations still reference this server. Cluster departure is blocked.",
  "operations.error.GATEWAY_DRIVER_LIFECYCLE_REQUIRED":
    "Install or adopt the complete gateway through its plugin. Standalone Traefik installation, replacement and removal are disabled; existing ingress and certificates are preserved.",
  "operations.error.SWARM_UNINSTALL_BLOCKED_PLUGIN":
    "This server still hosts plugin instances and cannot leave their shared Swarm cluster. Resolve the instances and business references first.",
  "operations.error.PLUGIN_DEPENDENCY_CYCLE":
    "Plugin dependencies contain a cycle. Update the package dependency declarations.",
  "operations.error.PLUGIN_DEPENDENCY_VERSION_MISMATCH":
    "Plugin dependencies require different versions on the same server. Align the pinned versions in the template and packages.",
  "operations.error.PLUGIN_PACKAGE_NOT_FOUND":
    "The required plugin package version is unavailable. Import that package first.",
  "operations.error.APPLICATION_ASSET_CONFLICT":
    "The target project already has an application asset with this name. Review the restore conflict.",
  "operations.error.APPLICATION_ASSET_INPUT_INVALID":
    "The application asset is invalid. Check its name, description and project.",
  "operations.error.APPLICATION_HAS_DEPLOYMENTS":
    "This application still has deployments. Remove them before deleting the application.",
  "operations.error.APPLICATION_NAME_INVALID": "Enter a valid application name.",
  "operations.error.ASSET_REFERENCE_BLOCKED":
    "Release the following bindings in the owning plugin first.",
  "operations.error.SECRET_ASSET_STILL_BOUND": "Remove server or source credential bindings first.",
  "operations.error.APPLICATION_TEMPLATE_PROVIDER_REQUIRED":
    "Select providers for deployment and any required build steps in the template.",
  "operations.error.PLUGIN_PACKAGE_IN_USE":
    "Stop affected instances and check dependencies, references and active tasks first.",
  "operations.error.APPLICATION_PROJECT_CHANGE_REQUIRES_NO_DEPLOYMENTS":
    "An application with deployments cannot move to another project.",
  "operations.error.APPLICATION_TEMPLATE_BINDING_INVALID":
    "The template bindings are invalid. Review server roles, service slots, plugin instances and secret references.",
  "operations.error.APPLICATION_TEMPLATE_CLUSTER_MISMATCH":
    "Runtime nodes and the gateway must belong to the selected deployment cluster. Review the server selection.",
  "operations.error.APPLICATION_TEMPLATE_CONFLICT":
    "A template with this ID already exists. Choose skip or overwrite in the import preview.",
  "operations.error.APPLICATION_TEMPLATE_DOCUMENT_INVALID":
    "The template file is invalid. Import a file in a supported template format.",
  "operations.error.APPLICATION_TEMPLATE_INSTANCE_NOT_READY":
    "A required plugin instance is not ready. Check its status and try again.",
  "operations.error.APPLICATION_TEMPLATE_INVALID":
    "The template configuration is invalid. Review its name, source and service declarations.",
  "operations.error.APPLICATION_TEMPLATE_NOT_FOUND":
    "The template was not found or has been removed. Refresh the template list.",
  "operations.error.APPLICATION_TEMPLATE_NOT_PORTABLE":
    "Templates cannot contain local server, instance, secret or runtime references. Bind those resources during installation.",
  "operations.error.APPLICATION_TEMPLATE_PLUGINS_INVALID":
    "The template plugin declarations are invalid. Review pinned versions, roles, configuration and permissions.",
  "operations.error.APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT":
    "Plugin configuration or permission requirements conflict on the same server. Review the template declarations and installed instance.",
  "operations.error.APPLICATION_TEMPLATE_PREVIEW_CHANGED":
    "The template or installation conditions have changed. Preview and confirm again.",
  "operations.error.APPLICATION_TEMPLATE_RELEASE_RECOVERY_REQUIRED":
    "The previous release outcome is unresolved. Recover that release in Deployment before resuming template installation.",
  "operations.error.APPLICATION_TEMPLATE_RESUME_INVALID":
    "This installation cannot be resumed. Review the original operation, deployment and completed steps.",
  "operations.error.APPLICATION_TEMPLATE_ROLE_INVALID":
    "The server role is unsupported. Select a role declared by the template.",
  "operations.error.APPLICATION_TEMPLATE_ROLE_REQUIRED":
    "Select a target server for every role required by the template.",
  "operations.error.APPLICATION_TEMPLATE_SERVER_NOT_READY":
    "The server is not ready. Check its connection and the plugin instances required by the template.",
  "operations.error.DEPLOYMENT_INPUT_INVALID":
    "The deployment is invalid. Check its application, name and configuration.",
  "operations.preview.serverReason": "Server “{target}” — {message}",
  "operations.preview.blocked":
    "Release checks failed. Review the deployment configuration and try again.",
  "operations.error.APPLICATION_DEPLOYMENT_MANAGER_REQUIRED":
    "Select a target server in Services. For Swarm, also select a manager in Swarm runtime.",
  "operations.error.APPLICATION_NOT_DEPLOYED": "No services have been deployed yet.",
  "operations.error.APPLICATION_REMOTE_QUERY_FAILED":
    "Unable to read service status. Check the deployment server connection.",
  "operations.error.APPLICATION_LOG_READ_FAILED":
    "Unable to read logs. Check the logging driver and the deployment server connection.",
  "operations.error.APPLICATION_RUNTIME_UNKNOWN":
    "Unable to verify runtime status. Check the deployment server connection.",
  "operations.error.APPLICATION_GENERATION_ACTIVE":
    "The current version is still in use and cannot be removed.",
  "operations.error.APPLICATION_GENERATION_NOT_FOUND":
    "Version not found. Refresh the runtime status.",
  "operations.error.APPLICATION_GENERATION_OPERATION_ACTIVE":
    "An operation is in progress for this version. Try again later.",
  "operations.error.APPLICATION_GENERATION_CLEANUP_REQUIRED":
    "In Actual Runtime State, confirm that the previous version is no longer receiving requests before cleaning it up.",
  "operations.error.APPLICATION_GENERATION_PENDING":
    "A release is unfinished. In Actual Runtime State, resume the release or clean up the pending version.",
  "operations.error.APPLICATION_RUNTIME_CHECK_REQUIRED":
    "Unable to verify remote services. Check the deployment server connection and refresh the runtime status.",
  "operations.error.APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED":
    "Single-host Docker requires one server. In Services, select the same target server for all services.",
  "operations.error.APPLICATION_DEPLOYMENT_NODE_REQUIRED":
    "In Services, select a target server for each service and save your changes.",
  "operations.error.APPLICATION_SERVICE_CONFIG_INVALID":
    "In Services, add at least one service and check the service names and target servers.",
  "operations.error.APPLICATION_SERVICE_NAME_INVALID":
    "In Services, check that service names and IDs are valid and unique.",
  "operations.error.APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT":
    "The selected server is unavailable to this project. Select another server.",
  "operations.error.APPLICATION_RUNTIME_KIND_INVALID":
    "In Deployment plan, select single-host Docker or a Swarm cluster.",
  "operations.error.APPLICATION_SOURCE_KIND_INVALID":
    "The application source does not match its configuration. Check the source in Deployment plan.",
  "operations.error.APPLICATION_DEPLOYMENT_CONFIG_REQUIRED":
    "Configure and save the deployment plan first.",
  "operations.error.APPLICATION_DEPLOYMENT_CONFIG_INVALID":
    "The deployment configuration contains unsupported fields. Refresh and edit it again.",
  "operations.error.APPLICATION_DEPLOYMENT_LOCATION_CHANGED":
    "The deployment location changed. Refresh and verify the target server before retrying.",
  "operations.error.APPLICATION_RUNTIME_UNINSTALL_REQUIRED":
    "This deployment still has remote services. Uninstall them before changing the deployment method, moving the deployment or deleting it.",
  "operations.error.APPLICATION_CONTAINER_CONFIG_INVALID":
    "Check the ports, mounts and commands in Container.",
  "operations.error.APPLICATION_SWARM_CONFIG_INVALID":
    "Check the deployment method and Swarm runtime settings. Single-host Docker does not support Swarm settings.",
  "operations.error.APPLICATION_SWARM_NAME_INVALID":
    "Check the overlay network name in Swarm runtime.",
  "operations.error.APPLICATION_REPLICAS_INVALID":
    "In Swarm runtime, set a positive integer replica count for each existing service.",
  "operations.error.APPLICATION_UPDATE_STRATEGY_INVALID":
    "Check the Swarm update policy and set the update order to start-first.",
  "operations.error.DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT":
    "The deployment manager is not available to this project. Select another server.",
  "operations.error.DEPLOYMENT_MANAGER_NOT_FOUND":
    "The deployment manager was not found. Select it again.",
  "operations.error.APPLICATION_READINESS_INVALID":
    "Check the HTTP path, ports and expected status codes.",
  "operations.error.APPLICATION_READINESS_REQUIRED":
    "Dual-generation releases require a service health check.",
  "operations.error.APPLICATION_RELEASE_STRATEGY_INVALID":
    "Select a maintenance or dual-generation release.",
  "operations.error.APPLICATION_COEXISTENCE_INVALID":
    "Specify whether the two versions may run together.",
  "operations.error.APPLICATION_COEXISTENCE_REQUIRED":
    "Confirm that both versions can run together and data migrations are backward compatible.",
  "operations.error.APPLICATION_CONTINUOUS_VOLUME_UNSUPPORTED":
    "Select a maintenance release when using persistent volumes.",
  "operations.error.APPLICATION_CONTINUOUS_PORT_UNSUPPORTED":
    "Dual-generation releases only support unpublished HTTP ports.",
  "operations.error.DEPLOYMENT_MANAGER_NOT_IN_SERVICES":
    "The manager must be one of the servers selected for services.",
  "operations.error.DEPLOYMENT_MANAGER_REQUIRED": "Select a manager in Swarm runtime.",
  "operations.error.DEPLOYMENT_MANAGER_ROLE_REQUIRED":
    "The deployment plugin cannot manage this cluster. Check its cluster role in Server Environment.",
  "operations.error.DEPLOYMENT_MANAGER_SSH_UNAVAILABLE":
    "SSH is unavailable on the deployment manager. Check its connection and key.",
  "operations.error.DEPLOYMENT_MANAGER_DOCKER_UNAVAILABLE":
    "A deployment plugin dependency is unavailable. Check the container runtime in Server Environment.",
  "operations.error.DEPLOYMENT_MANAGER_SWARM_MANAGER_REQUIRED":
    "Cluster management for the deployment plugin is not ready. Verify the cluster in Server Environment.",
  "operations.error.DEPLOYMENT_NAME_CONFLICT":
    "This application already has a deployment with this name. Choose another name.",
  "operations.error.DEPLOYMENT_NAME_INVALID": "Enter a valid deployment name.",
  "operations.error.DEPLOYMENT_NOT_FOUND":
    "The deployment was not found or has been removed. Refresh and select it again.",
  "operations.error.DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED":
    "Install and enable a Deployment plugin instance with the build role on the build server.",
  "operations.error.DEPLOYMENT_PLUGIN_NOT_RUNNING":
    "The Deployment plugin instance is not running. Check and start it in the plugin workspace.",
  "operations.error.DEPLOYMENT_RESTORE_INCOMPLETE":
    "A deployment in the backup is missing its application. Review the archive and run the restore preview again.",
  "operations.error.DEPLOYMENT_SELECTION_REQUIRED":
    "This application has multiple deployments. Select the deployment to operate on.",
  "operations.error.DEPLOYMENT_SERVER_NOT_AVAILABLE_TO_PROJECT":
    "The deployment server is not available to this project. Select another server.",
  "operations.error.DEPLOYMENT_SERVER_NOT_FOUND":
    "The deployment server was not found. Select it again.",
  "operations.error.DEPLOYMENT_SERVER_REQUIRED":
    "In Services, select a target server and save your changes.",
  "operations.error.DEPLOYMENT_SERVER_SSH_UNAVAILABLE":
    "SSH is unavailable on the deployment server. Check its connection and key.",
  "operations.error.DEPLOYMENT_SERVER_DOCKER_UNAVAILABLE":
    "A deployment plugin dependency is unavailable. Check the container runtime in Server Environment.",
  "operations.error.DEPLOYMENT_SERVER_SWARM_UNAVAILABLE":
    "The deployment plugin cluster capability is not ready. Verify membership in Server Environment.",
  "operations.action.install_application_template": "Install application template",
  "operations.action.deploy_application": "Release deployment",
  "operations.error.SECRET_TAG_LIMIT": "Select up to 32 tags per secret.",
  "operations.error.SECRET_TAG_NOT_FOUND": "The tag was removed. Refresh and try again.",
  "operations.error.SECRET_TAG_NAME_INVALID": "Enter a tag name within 80 bytes.",
  "operations.error.SECRET_TAG_CONFLICT": "A tag with this name already exists.",
  "operations.error.SECRET_MATERIAL_KIND_INVALID":
    "The secret does not match the declared material format.",
  "operations.action.save_secret_tag": "Save secret tag",
  "operations.action.delete_secret_tag": "Delete secret tag",

  "operations.error.APPLICATION_CONFIGURATION_CHANGED":
    "The application configuration changed. Refresh before editing again.",
  "operations.error.APPLICATION_PUBLISHED_PORT_IN_USE":
    "Clear the published mapping in Gateway before removing its port or service declaration.",
  "operations.error.APPLICATION_PUBLISHED_PORT_INVALID":
    "Published ports must be between 1 and 65535. Leave empty to unpublish.",
  "operations.action.adopt_server_deployment": "Adopt deployment",
  "operations.error.DEPLOYMENT_REVISION_CONFLICT":
    "The remote deployment has changed. Open Project deployments → Server inventory, refresh discovery and review the latest revision before adopting it.",
  "operations.error.DEPLOYMENT_ROUTE_CONFLICT":
    "Ops could not verify the current route on the gateway. Check for other route operations, then refresh discovery and review the gateway rules.",
  "operations.error.DEPLOYMENT_PROJECT_CONFLICT":
    "The selected project conflicts with the existing deployment. Check the project name, application ID and cluster.",
  "operations.error.DEPLOYMENT_BINDINGS_REQUIRED":
    "Review the missing items in Project deployments → Server inventory, connect the required nodes and complete the bindings in the application configuration.",
  "operations.error.DEPLOYMENT_DISCOVERY_FAILED":
    "Deployment discovery failed. Check the server connection and refresh discovery in Project deployments → Server inventory.",
  "operations.error.DEPLOYMENT_INVENTORY_UNAVAILABLE":
    "Ops could not read the Swarm status. Check Docker on the server and the SSH deployment credential.",
  "operations.error.DEPLOYMENT_INVENTORY_INCOMPLETE":
    "The server returned an incomplete inventory. Check the services and nodes on the manager, then refresh discovery.",
  "operations.error.DEPLOYMENT_INVENTORY_INVALID":
    "Ops could not read the deployment inventory returned by the server. Check Docker on the manager.",
  "operations.error.DEPLOYMENT_MANIFEST_INVALID":
    "The deployment record is invalid. Review the service labels and the published application configuration.",
  "operations.error.DEPLOYMENT_MANIFEST_CONFLICT":
    "The deployment record on the service differs from the expected revision. Refresh discovery and review the configuration differences.",
  "operations.error.DEPLOYMENT_SERVICE_UNSUPPORTED":
    "The service identifier or deployment mode does not support automatic adoption. Review the Swarm service mode and Ops labels.",
  "operations.error.DEPLOYMENT_ADOPTION_INVALID":
    "The adoption details are invalid. Check the project name, application name and selected deployment.",
  "operations.error.DEPLOYMENT_ADOPTION_UNAVAILABLE":
    "This deployment is unavailable for adoption. Refresh discovery and verify the application and service ownership on the manager.",
  "operations.error.DEPLOYMENT_ADOPTION_WRITE_FAILED":
    "Ops could not update the service ownership labels. Refresh discovery and check the labels on each service and write access on the manager.",
  "operations.error.DEPLOYMENT_ADOPTION_UNVERIFIED":
    "Ops could not verify ownership after adoption. Refresh discovery and review the project and application IDs on the original services.",
  "operations.error.SERVER_CONNECTION_CHANGED":
    "The server connection has changed. Verify the SSH host fingerprint again in the connection settings.",
  "operations.error.SSH_HOST_KEY_TRUST_REQUIRED":
    "Verify and confirm the server’s SSH host fingerprint in the connection settings.",
  "operations.action.bind_jenkins_access": "Bind Jenkins access",
  "operations.action.unbind_jenkins_access": "Revoke Jenkins access",
  "operations.publishLogs": "Publishing logs",
  "operations.bindingMaterialNotReady": "Credential material is not ready for new bindings",
  "operations.bindingCanUnbind":
    "Existing server bindings can still be removed. Add new bindings after the material becomes available.",
  "operations.waitingSlot": "Waiting for an available execution slot",
  "operations.waitingPredecessors": "Waiting for {count} earlier operations",
  "operations.waitingConfirmation": "Waiting for confirmation",
  "operations.logs": "Logs",
  "operations.startLogs": "Start logs",
  "operations.stopLogs": "Stop logs",
  "operations.historyDescription": "View task status and execution logs.",
  "operations.filterStatus": "Filter operation status",
  "operations.allStatuses": "All statuses",
  "operations.status.queued": "Queued",
  "operations.status.running": "In progress",
  "operations.status.succeeded": "Succeeded",
  "operations.status.failed": "Failed",
  "operations.status.cancelled": "Cancelled",
  "operations.previousPage": "Previous",
  "operations.nextPage": "Next",
  "operations.page": "Page {page} · {total} records",
  "operations.paginationLabel": "Logs pagination",
  "operations.paginationSummary": "Showing {start}–{end} of {total}",
  "operations.paginationEmpty": "0 records",
  "operations.historyFailed": "Could not load operation history",
  "operations.emptyHistory": "No operation logs yet",
  "operations.emptyHistoryDescription": "Submitted tasks will appear here.",
  "operations.operationId": "Operation ID",
  "operations.viewLogs": "View logs",
  "operations.logReadFailed": "Could not load logs",
  "operations.emptyLogs": "No execution logs are available for this operation.",
  "operations.waitingLogs": "The task is queued. Logs will appear when execution starts.",
  "operations.loadMore": "Load earlier logs",
  "operations.queuePosition": "Queue position: {position}",
  "operations.cancel": "Cancel task",
  "operations.cancelTitle": "Cancel this task?",
  "operations.cancelDescription":
    "Queued tasks will be removed from the queue. Running tasks will receive a stop request; check the logs for the result.",
  "operations.cancelFailed": "Could not cancel task",
  "operations.activeBuildQueue":
    "A release is already active. New submissions will join the queue.",
  "operations.editorEdit": "Edit",
  "operations.editorPreview": "Preview",
  "operations.editorFormat": "Format",
  "operations.editorInvalid": "Invalid JSON",
  "operations.action.install_docker_engine": "Install Docker Engine",
  "operations.action.uninstall_docker_engine": "Uninstall Docker Engine",
  "operations.action.install_docker_swarm": "Join / initialize Swarm",
  "operations.action.uninstall_docker_swarm": "Dissolve or leave Swarm cluster",
  "operations.action.reconfigure_docker_swarm": "Maintain Swarm connection",
  "operations.action.rebuild_docker_swarm": "Back up and rebuild Swarm",
  "operations.action.recover_docker_swarm_rebuild": "Continue Swarm recovery",
  "operations.action.install_traefik_gateway": "Install Traefik gateway",
  "operations.action.uninstall_traefik_gateway": "Uninstall Traefik gateway",
  "operations.action.install_frps": "Install FRPS tunnel server",
  "operations.action.uninstall_frps": "Uninstall FRPS tunnel server",
  "operations.action.install_jenkins": "Install Jenkins runner",
  "operations.action.uninstall_jenkins": "Uninstall Jenkins runner",
  "operations.action.install_monitoring_agent": "Enable monitoring",
  "operations.action.uninstall_monitoring_agent": "Uninstall monitoring Agent",
  "operations.action.request_jenkins_release": "Build and release",
  "operations.action.start_application": "Start application",
  "operations.action.stop_application": "Stop application",
  "operations.action.restart_application": "Restart application",
  "operations.action.uninstall_application": "Uninstall application",
  "operations.action.save_gateway_route": "Save gateway draft",
  "operations.action.apply_gateway_route": "Publish gateway route",
  "operations.action.delete_gateway_route": "Delete gateway route",
  "operations.action.apply_route": "Publish route",
  "operations.action.apply_domain_redirect": "Publish redirect",
  "operations.action.remove_domain_redirect": "Revoke and remove",
  "operations.action.disable_route": "Disable route",
  "operations.action.delete_route": "Delete route",
  "operations.action.install_environment": "Install environment",
  "operations.action.apply_environment_config": "Apply environment configuration",
  "operations.action.uninstall_environment": "Uninstall environment",
  "operations.action.create_secret_asset": "Create credential",
  "operations.action.rotate_secret_asset": "Rotate credential",
  "operations.action.verify_certificate": "Verify certificate",
  "operations.action.start_frp_tunnel": "Start tunnel",
  "operations.action.stop_frp_tunnel": "Stop tunnel",
  "operations.action.restore_backup": "Restore backup",
  "operations.action.restore_backup_overwrite": "Overwrite and restore backup",
  "operations.error.MONITORING_AGENT_CONFIG_INVALID":
    "The monitoring Agent configuration is invalid. Check its server configuration and retry.",
  "operations.error.MONITORING_AGENT_CONFIG_READ_FAILED":
    "Cannot read the monitoring Agent configuration. Check SSH connectivity and file permissions.",
  "operations.error.MONITORING_AGENT_INSTALLATION_INCOMPLETE":
    "The monitoring Agent installation is incomplete. Check the existing installation on the server.",
  "operations.error.MONITORING_AGENT_NOT_INSTALLED":
    "The monitoring Agent is not installed. Select “Enable monitoring” first.",
  "operations.error.MONITORING_AGENT_SERVER_MISMATCH":
    "The Agent belongs to a different server. Check the selected server and Agent ownership.",
  "operations.error.MONITORING_AGENT_REPORT_INVALID":
    "Cannot verify the Agent report. Check its server ID and sample time.",
  "operations.error.MONITORING_AGENT_REPORT_UNAVAILABLE":
    "Cannot read the Agent report. Check the monitoring service on the server and retry.",
  "operations.error.MONITORING_AGENT_PLATFORM_PROBE_FAILED":
    "Cannot identify the server platform. Check SSH connectivity and probe again.",
  "operations.error.MONITORING_AGENT_PLATFORM_UNSUPPORTED":
    "Server monitoring currently supports Linux servers running systemd.",
  "operations.error.MONITORING_AGENT_SERVICE_CHANGE_FAILED":
    "Cannot change the monitoring service state. Check its server logs and retry.",
  "operations.error.MONITORING_AGENT_SERVICE_NOT_ACTIVE":
    "The monitoring service is not running normally. Check its status on the server and retry.",
  "operations.error.MONITORING_AGENT_SERVICE_OWNERSHIP_INVALID":
    "The monitoring service differs from the OPS registration. Verify the existing server service first.",
  "operations.error.MONITORING_AGENT_SERVICE_PROBE_FAILED":
    "Cannot read the monitoring service state. Check SSH connectivity and refresh.",
  "operations.error.MONITORING_AGENT_SERVICE_STOP_FAILED":
    "The monitoring service could not stop. Check its server logs and retry.",
  "operations.error.MONITORING_LEGACY_SERVICE_RETAINED":
    "This instance still owns a legacy health service. Verify and resolve that service through controlled maintenance before uninstalling server monitoring.",
  "operations.error.CERTIFICATE_ACCOUNT_NAME_INVALID": "Enter an account name within 120 bytes.",
  "operations.error.CERTIFICATE_ACCOUNT_NOT_FOUND":
    "The signing account was removed or is unavailable. Refresh and try again.",
  "operations.error.CERTIFICATE_ACCOUNT_IN_USE":
    "The account is referenced by an instance, template, or pending operation. Only its name can be changed.",
  "operations.error.CERTIFICATE_ACCOUNT_NAME_CONFLICT":
    "A signing account with this name already exists.",
  "operations.action.save_certificate_account": "Save signing account",
  "operations.action.delete_certificate_account": "Delete signing account",
  "operations.action.handover_gateway_certificates": "Adopt existing gateway certificates",
  "operations.error.CERTIFICATE_PLUGIN_NOT_RUNNING":
    "Start this server's certificate instance, then run preflight again.",
  "operations.error.CERTIFICATE_PLUGIN_NOT_CONFIGURED":
    "Configure the certificate instance with a valid signing account first.",
  "operations.error.CERTIFICATE_ACCOUNT_REQUIRED":
    "Select a saved signing account for the certificate instance, then run preflight again.",
  "operations.error.DOMAIN_SERVER_IDS_INVALID": "Select valid target servers.",
  "operations.error.DOMAIN_SERVER_NOT_FOUND":
    "The selected server is unavailable. Select another server.",
  "operations.error.DOMAIN_NOT_FOUND": "Domain not found. Refresh the domain list.",
  "operations.error.SERVER_REFERENCED_BY_DOMAIN":
    "Remove this server from its associated domains first.",
  "operations.error.CERTIFICATE_LOCAL_ENTRY_REQUIRED":
    "Choose a signing instance on the same server as the HTTP-01 validation entrypoint.",
  "operations.error.TRAEFIK_NETWORK_INVALID":
    "Check the driver and ownership of the dedicated gateway Docker bridge network.",
  "operations.error.CERTIFICATE_DOMAIN_SERVER_REQUIRED":
    "In Domains, associate every domain on this certificate with the current HTTP-01 validation server.",
  "operations.error.CERTIFICATE_GATEWAY_UNAVAILABLE":
    "The gateway is unavailable. Check its connection and health in instance details.",
  "operations.error.CERTIFICATE_SSH_UNAVAILABLE":
    "The server is unreachable. Check SSH in connection details, then retry.",
  "operations.error.CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER":
    "Another signing owner is registered. Verify ownership before adoption.",
  "operations.error.CERTIFICATE_ADOPTION_MATERIAL_REQUIRED":
    "Original certificate material is incomplete or unmatched. Check the gateway's original certificates and domains.",
  "operations.error.CERTIFICATE_FINGERPRINT_MISMATCH":
    "Certificate fingerprints differ. Check the original certificate and recovery result before retrying.",
  "operations.error.CERTIFICATE_MATERIAL_INVALID":
    "The original certificate and private key do not match. Verify the original material and repeat preflight.",
  "operations.error.CERTIFICATE_VALIDITY_INVALID":
    "The original certificate is outside its validity period. Check its validity first.",
  "operations.error.CERTIFICATE_DOMAIN_MISMATCH":
    "The original certificate does not cover its registered domains. Verify the domain and certificate associations.",
  "operations.error.CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED":
    "This instance version does not support the capability. Review available versions and upgrade impact first.",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH":
    "Existing certificates and the target instance use different signing accounts. Verify the account and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_REQUIRED":
    "The original signing account cannot be verified. Check the gateway's ACME account configuration.",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_INVALID":
    "The original ACME account status, registration URL, or private key is incomplete or invalid. Verify the original account material and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_UNSUPPORTED":
    "Only the original account in the same Let's Encrypt production or staging directory can be inherited. Verify the target instance's certificate authority configuration.",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_CONFLICT":
    "The target instance already has another account, or the original gateway has conflicting accounts. Verify account ownership and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_CERTIFICATES_REQUIRED":
    "No existing certificates can be adopted on this server. Check certificate assets and gateway associations.",
  "operations.error.CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED":
    "The existing gateway configuration is outside this workflow's scope. Preserve it and review the maintenance plan.",
  "operations.error.CERTIFICATE_HANDOVER_UNTRACKED_CERTIFICATE":
    "The gateway has unregistered certificates. Verify all consumers and certificate assets first.",
  "operations.error.CERTIFICATE_HANDOVER_VALID_CERTIFICATE_REQUIRED":
    "An existing certificate has not been verified as valid. Check certificate status first.",
  "operations.error.CERTIFICATE_HANDOVER_REVISION_CHANGED":
    "Configuration changed after preflight. Cancel this confirmation and run preflight again.",
  "operations.error.CERTIFICATE_HANDOVER_REMOTE_FAILED":
    "The remote adoption check failed. Review task logs and verify the server connection.",
  "operations.error.CERTIFICATE_HANDOVER_BACKUP_FAILED":
    "The maintenance backup failed. Check server storage and permissions, then repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_REQUIRED":
    "Automatic recovery is incomplete. Review task logs and retained recovery material, and finish recovery before continuing.",
  "operations.error.CERTIFICATE_HANDOVER_ROLLED_BACK":
    "Adoption was rolled back. Review task logs to confirm recovery, then repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_BACKEND_UNHEALTHY":
    "Application backends are unhealthy. Restore their availability in the gateway first.",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UNHEALTHY":
    "Gateway health checks failed. Inspect the gateway instance first.",
  "operations.error.CERTIFICATE_HANDOVER_ROUTE_UNAVAILABLE":
    "An application entry is unavailable. Check gateway routes, then repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_VERIFICATION_FAILED":
    "Adoption verification failed. Review task logs and the recovery result.",
  "operations.error.CERTIFICATE_HANDOVER_CONFLICT":
    "This instance has an unfinished adoption. Inspect and resolve the original task first.",
  "operations.error.CERTIFICATE_HANDOVER_INVALID":
    "Adoption material is invalid. Cancel this confirmation and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_NOT_READY":
    "Adoption preparation is incomplete. Review task logs and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_WATCHDOG_START_FAILED":
    "The rollback watchdog could not start; the gateway was not switched. Check systemd support on the server and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UPDATE_FAILED":
    "The gateway service update failed and recovery was attempted. Review the recovery result and server connection.",
  "operations.error.CERTIFICATE_HANDOVER_REMOTE_COMMAND_FAILED":
    "A remote maintenance command failed. Review task logs and server status.",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_RUNTIME_REQUIRED":
    "Recovery tools are missing on the server. Prepare the maintenance environment and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UNMANAGED":
    "This gateway is not managed by OPS. Verify its management ownership first.",
  "operations.error.CERTIFICATE_HANDOVER_OLD_OWNER_MISSING":
    "The previous signing owner is unknown. Check the gateway's current signing configuration.",
  "operations.error.CERTIFICATE_HANDOVER_DYNAMIC_SCOPE_UNSUPPORTED":
    "Gateway dynamic configuration contains unsupported adoption content. Review maintenance scope first.",
  "operations.error.CERTIFICATE_HANDOVER_DYNAMIC_FORMAT_UNSUPPORTED":
    "Gateway dynamic configuration cannot be read. Check its format first.",
  "operations.error.CERTIFICATE_HANDOVER_CHALLENGE_ROUTE_UNVERIFIED":
    "HTTP-01 forwarding is unverified. Check the challenge route from the gateway to the certificate instance.",
  "operations.error.CERTIFICATE_HANDOVER_BUSINESS_RESOLVER_REFERENCE":
    "Business routes still reference the previous issuer directly. Review their migration plan first.",
  "operations.error.CERTIFICATE_HANDOVER_DEACTIVATE_FAILED":
    "The new signing owner could not be stopped. Review recovery logs and resolve the original adoption task.",
  "operations.error.CERTIFICATE_HANDOVER_SERVICE_REVISION_CONFLICT":
    "The gateway service changed during maintenance. Review task logs and verify current configuration.",
  "operations.error.CERTIFICATE_HANDOVER_CHECKPOINT_CONFLICT":
    "Maintenance checkpoints conflict. Resolve the original adoption task and its recovery result first.",
  "operations.error.CERTIFICATE_HANDOVER_DEADLINE_EXCEEDED":
    "Adoption exceeded the maintenance budget. Review automatic recovery progress and results.",
  "operations.error.CERTIFICATE_HANDOVER_ACTION_INVALID":
    "The adoption action is invalid. Refresh the page and repeat preflight.",
  "operations.error.CERTIFICATE_HANDOVER_EXISTING_REGISTRATION":
    "The target instance has already registered related certificates. Verify existing ownership and adoption records.",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_NOT_RUNNING":
    "The gateway is not running. Start and verify it before repeating preflight.",
  "operations.error.CERTIFICATE_HANDOVER_OLD_OWNER_RUNNING":
    "The previous signing owner is still running. Review adoption logs and verify the switch state.",
  "operations.error.CERTIFICATE_HANDOVER_PENDING":
    "Certificate adoption is unfinished. Check the original task's progress first.",
  "operations.error.CERTIFICATE_HANDOVER_PREFLIGHT_REQUIRED":
    "Run preflight again from the certificate instance's adoption entry, then confirm maintenance.",
} as const;
