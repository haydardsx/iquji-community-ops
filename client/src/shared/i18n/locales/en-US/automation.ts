import type { zhCNAutomation } from "../zh-CN/automation";

export const enUSAutomation: { [K in keyof typeof zhCNAutomation]: string } = {
  "automation.label.release_check": "Check software updates",
  "automation.effect.release_check":
    "Target: workspace. Read official release metadata without downloading or installing.",

  "automation.label.certificate_handover_preview": "Preview existing gateway certificate adoption",
  "automation.effect.certificate_handover_preview":
    "Verify original certificate fingerprints, ownership, and maintenance scope on the authorized server and return a preview revision. Private keys are not returned and the gateway is not switched.",
  "automation.label.certificate_handover": "Adopt existing gateway certificates",
  "automation.effect.certificate_handover":
    "After confirmation, adopt all certificates on the target gateway using the preview revision, retaining original fingerprints and briefly switching signing ownership. The two-minute maintenance budget includes recovery.",
  "automation.label.monitoring_agent_rebind_preview": "Verify existing monitoring Agent",
  "automation.effect.monitoring_agent_rebind_preview":
    "Read only verification of the existing Agent on the target server, producing a rebind revision.",
  "automation.label.monitoring_agent_rebind": "Rebind monitoring Agent",
  "automation.effect.monitoring_agent_rebind":
    "Confirm an Agent server identity change while preserving history, limited to authorized servers.",
  "automation.label.certificate_accounts": "View issuance accounts",
  "automation.effect.certificate_accounts":
    "Read account settings and secret references without accessing private keys or EAB values.",
  "automation.label.certificate_account_save": "Save issuance account",
  "automation.effect.certificate_account_save":
    "Create or update an authorized account after confirmation. Issuance settings in use cannot change.",
  "automation.label.certificate_account_delete": "Delete issuance account",
  "automation.effect.certificate_account_delete":
    "Delete unused account settings after confirmation, keeping remote certificates.",
  "automation.label.tunnel_preview": "Preview tunnel and dependencies",
  "automation.effect.tunnel_preview":
    "Reads the selected tunnel server and gateway, checking access settings and planned dependencies without installation or activation.",
  "automation.label.tunnel_create": "Create tunnel and prepare instance",
  "automation.effect.tunnel_create":
    "After confirmation, the Worker prepares explicitly approved missing tunnel instances and starts the tunnel. A separate gateway and instance installation each require authorization.",
  "automation.label.domain_certificate_bind": "Bind domain certificate",
  "automation.effect.domain_certificate_bind":
    "Update the approved domain certificate reference after checking its previous binding. Private keys are not delivered and the entry point is not redeployed.",

  "automation.label.server_shared_environment": "View shared environment & dependencies",
  "automation.effect.server_shared_environment":
    "Read the selected server's container environment, cluster members, consumers and maintenance scope.",
  "automation.label.deployment_list": "List application deployments",
  "automation.effect.deployment_list":
    "Read the independent deployments of the selected application asset.",
  "automation.label.deployment_get": "Read deployment details",
  "automation.effect.deployment_get":
    "Read the selected deployment’s source, runtime configuration and release state.",

  "automation.label.template_install_preview": "Preview template installation",
  "automation.effect.template_install_preview":
    "Check the selected application template, server roles and dependencies without changes.",
  "automation.label.template_install": "Install application template",
  "automation.effect.template_install":
    "After confirmation, create a deployment for the selected application and prepare plugins on approved servers.",
  "automation.label.secret_tags": "View secret tags",
  "automation.effect.secret_tags": "Read classification tags without secret material.",
  "automation.label.secret_tag_save": "Save secret tag",
  "automation.effect.secret_tag_save":
    "Create or rename tags for approved targets after confirmation.",
  "automation.label.secret_tag_delete": "Delete secret tag",
  "automation.effect.secret_tag_delete":
    "Remove classification while preserving secrets and business references.",

  "automation.label.gateway_health": "Gateway health",
  "automation.effect.gateway_health":
    "Read the applied route revisions and target health on the selected server.",
  "automation.label.plugin_packages": "Plugin packages",
  "automation.effect.plugin_packages":
    "Plugin packages; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_instances": "Server plugin instances",
  "automation.effect.plugin_instances":
    "Server plugin instances; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_import": "Import plugin package",
  "automation.effect.plugin_import":
    "Import plugin package; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_remove_package": "Remove plugin package",
  "automation.effect.plugin_remove_package":
    "Remove plugin package; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_install": "Install plugin instance",
  "automation.effect.plugin_install":
    "Install plugin instance; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_configure": "Configure plugin and grants",
  "automation.effect.plugin_configure":
    "Configure plugin and grants; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_start": "Start plugin",
  "automation.effect.plugin_start":
    "Start plugin; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_stop": "Stop plugin",
  "automation.effect.plugin_stop":
    "Stop plugin; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_upgrade": "Upgrade plugin",
  "automation.effect.plugin_upgrade":
    "Upgrade plugin; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_uninstall": "Uninstall plugin",
  "automation.effect.plugin_uninstall":
    "Uninstall plugin; restricted to approved targets, with confirmation for changes.",
  "automation.label.plugin_invoke": "Invoke plugin action",
  "automation.effect.plugin_invoke":
    "Invoke plugin action; restricted to approved targets, with confirmation for changes.",

  "automation.label.application_generation_recover": "Recover release",
  "automation.effect.application_generation_recover":
    "Verify the original services and route revision, then recover the release.",
  "automation.label.application_generations": "Release generations",
  "automation.effect.application_generations": "Read the active generation and retained services.",
  "automation.label.application_generation_cleanup": "Clean up old generation",
  "automation.effect.application_generation_cleanup":
    "Delete retained services; unfinished connections may be interrupted.",
  "automation.label.server_deployments": "View deployments",
  "automation.effect.server_deployments":
    "Read the selected server’s last inventory and missing bindings.",
  "automation.label.server_deployments_refresh": "Refresh deployments",
  "automation.effect.server_deployments_refresh":
    "Inspect managed services and routes and update the local project inventory.",
  "automation.label.server_deployment_adopt": "Adopt deployment",
  "automation.effect.server_deployment_adopt":
    "Record verified project and application ownership on the selected server.",
  "automation.intro": "Manage local MCP clients and their tool permissions.",
  "automation.desktopTitle": "Desktop app required",
  "automation.newClient": "New client",
  "automation.editClient": "Edit client",
  "automation.emptyTitle": "No MCP clients",
  "automation.emptyBody":
    "Create a client to assign tool permissions and generate a connection config.",
  "automation.colClient": "Client",
  "automation.colPermissions": "Permissions",
  "automation.colActions": "Actions",
  "automation.clientPlaceholder": "e.g. Claude Desktop, Cursor",
  "automation.toolsSectionTitle": "Tool Permissions",
  "automation.presetTitle": "Permission preset",
  "automation.preset.guide": "Guide only",
  "automation.preset.readonly": "Read only",
  "automation.preset.operations": "Daily operations",
  "automation.preset.custom": "Custom",
  "automation.presetDescription.guide":
    "Find resources and controls. You complete changes in the app.",
  "automation.presetDescription.readonly":
    "Read resources, runtime status and standard logs without business changes.",
  "automation.presetDescription.operations":
    "Inspect, refresh discovery, release and restart apps. Each release and restart still requires confirmation.",
  "automation.presetDescription.custom":
    "Choose tools and modes individually. New clients start with the command catalog only.",
  "automation.presetScope":
    "Presets retain existing target limits. New permissions cover all targets; narrow them below. No confirmations are bypassed.",
  "automation.reviewPermissions": "Review & adjust",
  "automation.grantedRatio": "{granted} / {total} authorized",
  "automation.summaryBreakdown": "{direct} direct · {guide} guide",
  "automation.noPermissions": "No authorized tools",

  "automation.guideOnly": "Guide only",
  "automation.directAction": "Direct",
  "automation.mixedModes": "By target",
  "automation.enabled": "Allowed",
  "automation.denied": "Disabled",
  "automation.guideScope": "Guide-only targets",
  "automation.directScope": "Direct targets",
  "automation.directCoversAll":
    "Direct access already covers all targets, including guide targets.",
  "automation.directOverlap": "Targets with both guide and direct access: {targets}.",
  "automation.effectiveExceptions": "Preapproved: {targets}",
  "automation.scope": "Scope",
  "automation.allTargets": "All targets",
  "automation.specificTargets": "Specified targets",
  "automation.targetList": "Allowed target IDs",
  "automation.targetListHint": "One exact ID per line. Wildcards are not supported.",
  "automation.approvedTargets": "Preapproved target IDs",
  "automation.approvedHint": "Leave blank to confirm every time; one ID per line",
  "automation.invalidScope":
    "Enter valid exact target IDs. Preapproved IDs must be within the allowed scope.",
  "automation.savePermissions": "Save changes",
  "automation.scopeBtn": "Scope",
  "automation.scopeDialogTitle": "Target Scope · {name}",
  "automation.scopeAllSummary": "All targets",
  "automation.scopeLimitedSummary": "{count} targets",
  "automation.scopePreapprovedSummary": "{count} preapproved",
  "automation.scopeNeedTargets": "Targets required",

  "automation.revokeConfirmTitle": "Revoke client?",
  "automation.revokeConfirmDesc":
    "Revoking “{name}” immediately invalidates its access token and blocks connected sessions.",
  "automation.configDialogTitle": "Connection Configuration",
  "automation.configGeneratedTip":
    "This config includes the access token and is only shown once. Copy and store it securely now.",

  "automation.searchPlaceholder": "Search tools by name or ID...",
  "automation.filterAllGroups": "All groups",
  "automation.filterAllLevels": "All statuses",
  "automation.filterGranted": "Authorized",
  "automation.filterDisabled": "Disabled",
  "automation.filterGuide": "Guide only",
  "automation.filterDirect": "Direct",
  "automation.filterMixed": "By target",
  "automation.requiresConfirmBadge": "Confirm",
  "automation.noMatchingCommands": "No matching tools",
  "automation.clearFilters": "Clear filters",

  "automation.group.tutorial": "Guidance",
  "automation.group.data": "Data Queries",
  "automation.group.window": "UI & Forms",
  "automation.group.logs": "Logs",
  "automation.group.operations": "Operations",

  "automation.label.tutorial_hint": "Show step hint",
  "automation.effect.tutorial_hint":
    "Display a text hint next to a tutorial step, attributed to this client.",
  "automation.label.tutorial_close": "Close tutorial",
  "automation.effect.tutorial_close": "Dismiss the active tutorial started by this client.",
  "automation.label.tutorial_previous": "Previous step",
  "automation.effect.tutorial_previous": "Go back to the previous step in the active tutorial.",
  "automation.label.tutorial_next": "Next step",
  "automation.effect.tutorial_next": "Advance to the next step in the active tutorial.",
  "automation.label.tutorial_goto": "Jump to step",
  "automation.effect.tutorial_goto":
    "Navigate to a specific tutorial step; reports if a form must be opened first.",
  "automation.label.tutorial_start": "Start tutorial",
  "automation.effect.tutorial_start":
    "Navigate to a tutorial entry page and display step guidance.",
  "automation.label.tutorial_state": "Read tutorial progress",
  "automation.effect.tutorial_state": "Read the active tutorial and current step progress.",
  "automation.label.tutorial_list": "List tutorials & steps",
  "automation.effect.tutorial_list":
    "List built-in tutorials, step IDs, target pages, and anchor controls.",
  "automation.label.action_guide": "Guide action",
  "automation.effect.action_guide":
    "Highlight an authorized control in the window so the user can complete the action.",
  "automation.label.command_catalog": "Command catalog",
  "automation.effect.command_catalog":
    "Read available commands, arguments, and page catalog for this client.",
  "automation.label.monitoring_summary": "Monitoring summary",
  "automation.effect.monitoring_summary":
    "Read workspace project, server, Swarm, and monitoring totals.",
  "automation.label.projects_list": "List projects & apps",
  "automation.effect.projects_list":
    "List project and application names and IDs across the workspace.",
  "automation.label.servers_list": "List servers",
  "automation.effect.servers_list":
    "List managed server names, addresses, runtimes, and observed status.",
  "automation.label.tunnels_list": "List tunnels",
  "automation.effect.tunnels_list": "List tunnel instances, bound servers, and running state.",
  "automation.label.templates_list": "List templates",
  "automation.effect.templates_list":
    "List template sources, ports, variables, and default deployment specs.",
  "automation.label.application_runtime": "Application runtime",
  "automation.effect.application_runtime":
    "Read Swarm services, nodes, and replica IDs for an application.",
  "automation.label.container_logs": "Container logs",
  "automation.effect.container_logs":
    "Read up to 30 minutes of stdout and stderr logs for an application service slot.",
  "automation.label.application_log_configure": "Configure app log command",
  "automation.effect.application_log_configure":
    "Set or clear the in-container log query command for an application.",
  "automation.label.application_logs": "Run app log query",
  "automation.effect.application_logs":
    "Run the saved log query command in a selected replica and return redacted output.",
  "automation.label.application_release": "Release application",
  "automation.effect.application_release":
    "Build or pull artifacts for an application and deploy to target services.",
  "automation.label.application_restart": "Restart application",
  "automation.effect.application_restart":
    "Queue an application restart; running replicas restart briefly.",
  "automation.label.operation_get": "Get operation status",
  "automation.effect.operation_get": "Read stage, state, and error summary for an OperationRun ID.",
  "automation.label.page_state": "Read window state",
  "automation.effect.page_state": "Read the active page, selection, tab, and open form fields.",
  "automation.label.page_open": "Open page or tab",
  "automation.effect.page_open":
    "Navigate to Home, Servers, Plugins, Domains, Projects, Secrets, Application templates or Settings.",
  "automation.label.page_control": "Operate view controls",
  "automation.effect.page_control":
    "Trigger registered filters, refreshes, or appearance theme/locale controls.",
  "automation.label.form_open": "Open form",
  "automation.effect.form_open": "Open a registered edit or creation form on the current page.",
  "automation.label.form_fill": "Fill form",
  "automation.effect.form_fill": "Write field values into a form opened by this client.",
  "automation.label.form_close": "Close form",
  "automation.effect.form_close": "Close a form opened by this client and discard drafts.",
  "automation.label.form_submit": "Submit form",
  "automation.effect.form_submit":
    "Save form data; creating a tunnel also submits its start operation.",
};
