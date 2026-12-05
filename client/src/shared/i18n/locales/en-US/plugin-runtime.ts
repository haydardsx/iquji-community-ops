export const enUSPluginRuntime = {
  "healthWorkspace.selectServer": "Select a server",
  "healthWorkspace.selectServerBody":
    "Choose a server to view host resources and monitoring status.",
  "healthWorkspace.targetCount": "{count} backend targets",
  "healthWorkspace.noMonitor": "Host monitoring is not installed",
  "healthWorkspace.monitoringUnavailable": "Monitoring status is unavailable",
  "healthWorkspace.monitoringUnavailableBody":
    "Check this server's monitoring service and connection, then refresh.",
  "healthWorkspace.readinessUnavailable": "Readiness status is unavailable",
  "healthWorkspace.readinessUnavailableBody":
    "Check the gateway's status and connection, then refresh.",
  "healthWorkspace.noMonitorBody":
    "Install monitoring on this server to see its status, version and latest heartbeat.",
  "healthWorkspace.noGatewayBody":
    "Configure a gateway and publish application routes to read backend readiness.",
  "healthWorkspace.configureGateway": "Configure gateway",
  "healthWorkspace.noTargets": "No readiness targets on this server",
  "healthWorkspace.noTargetsBody":
    "After application routes are published, their backend targets and probe results appear here.",
  "healthWorkspace.manageRoutes": "Manage application routes",
  "healthWorkspace.monitoringHelp": "About host monitoring",
  "healthWorkspace.readinessHelp": "Readiness rules",
  "pluginRuntime.serverMissing": "The selected server is unavailable",
  "pluginRuntime.chooseServer":
    "Choose a server to continue. The operation target is never changed automatically.",
  "pluginRuntime.probe": "Readiness check",
  "pluginRuntime.generation": "Generation",
  "pluginRuntime.counters": "Probe counters",
  "pluginRuntime.accepting": "Accepts new requests",
  "pluginRuntime.draining": "No new requests",
  "pluginRuntime.notReceiving": "Not receiving traffic",
  "pluginRuntime.notInstalled": "Not installed",

  "pluginRuntime.tinyslb": "Cluster and gateway runtime",
  "pluginRuntime.health": "Monitoring Agent",
  "pluginRuntime.server": "Server",
  "pluginRuntime.loading": "Loading…",
  "pluginRuntime.loadFailed": "Unable to load data",
  "pluginRuntime.noServers": "No servers yet",
  "pluginRuntime.addServer": "Add an SSH connection from Servers first.",
  "pluginRuntime.noInstances": "No instances installed",
  "pluginRuntime.installHint": "Select a server and package version to install an instance.",
  "pluginRuntime.frpsInstallHint":
    "Installing an instance installs or adopts FRPS on the selected server. You can then create a tunnel without installing FRPS again.",
  "pluginRuntime.notChecked": "Not checked yet",
  "pluginRuntime.upgrade": "Upgrade",
  "pluginRuntime.builtinConfig":
    "This plugin uses managed configuration. Manage its resources from the plugin workspace.",
  "pluginRuntime.confirmEffect":
    "This changes the plugin on the selected server. Existing business references will be checked.",
  "pluginRuntime.operationFailed": "Operation could not be completed",
  "pluginRuntime.advanced": "Advanced configuration",
  "pluginRuntime.actions": "Plugin actions",
  "pluginRuntime.openJenkins": "Open console",
  "pluginRuntime.jenkinsUnbound":
    "Configure Jenkins access under Project deployment → Servers and instances",
  "pluginRuntime.target": "Backend target",
  "pluginRuntime.readiness": "Status",
  "pluginRuntime.ready": "Ready",
  "pluginRuntime.unready": "Not ready",
  "pluginRuntime.successes": "Consecutive successes",
  "pluginRuntime.failures": "Consecutive failures",
  "pluginRuntime.observed": "Last observation",
  "pluginRuntime.version": "Version",
  "pluginRuntime.heartbeat": "Last heartbeat",
  "pluginRuntime.monitoring": "Host monitoring",
  "pluginRuntime.monitoringHint":
    "Monitoring Agent collects host metrics independently of Docker and gateways. Network values are cumulative totals since host startup; metrics unavailable from older agents display —.",
  "pluginRuntime.readinessTitle": "Application readiness",
  "pluginRuntime.readinessHint":
    "Remote probes admit targets after 2 successes and remove them after 3 failures. They continue when the desktop is closed.",
  "pluginRuntime.gateway": "Gateway server",
  "pluginRuntime.noGateway": "No gateway available",
  "pluginRuntime.gatewayHint": "Install or adopt a gateway in Gateway to view backend readiness.",
  "pluginRuntime.permission.status-read": "Read runtime status",
  "pluginRuntime.permission.certificate-eab": "Read EAB secret references",
  "pluginRuntime.permission.certificate-request": "Issue and renew certificates",
  "pluginRuntime.permission.certificate-release": "Release certificate signing ownership",
  "healthWorkspace.networkReceived": "Total received",
  "healthWorkspace.networkSent": "Total sent",
  "healthWorkspace.resources": "Resource usage",
  "healthWorkspace.network": "Network traffic",
} as const;
