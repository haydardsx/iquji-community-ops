export const enUSMonitoringRebind = {
  "operations.error.MONITORING_REBIND_COMMIT_UNCERTAIN":
    "The database commit could not be confirmed. Keep the original operation ID and inspect its status and Agent identity after reconnecting; avoid reinstalling the Agent.",
  "monitoringRebind.recover": "Recover and retry",
  "monitoringRebind.recoveryImpact":
    "The previous rebind requires recovery. Confirmation restores the original configuration and verifies it before retrying the same Agent rebind. The original operation and history are retained.",

  "monitoringRebind.title": "Rebind existing Agent",
  "monitoringRebind.description":
    "Select an Agent whose previous server record no longer exists. Verify its configuration, service and live report on this server while retaining its installation identity and monitoring history.",
  "monitoringRebind.source": "Existing Agent",
  "monitoringRebind.none":
    "No eligible Agent is available, or this server already has an installed Agent.",
  "monitoringRebind.check": "Verify identity",
  "monitoringRebind.confirm": "Confirm rebind",
  "monitoringRebind.oldIdentity": "Previous server identity",
  "monitoringRebind.newIdentity": "Current server identity",
  "monitoringRebind.fingerprint": "Trusted SSH fingerprint",
  "monitoringRebind.impact":
    "Change only the Agent server identity and restart the currently running Agent. Reassign its historical samples to this server. Retain credentials, port, binary, service definition and installation dates.",
  "monitoringRebind.failed": "Agent verification or rebind did not complete",
  "operations.action.rebind_monitoring_agent": "Rebind monitoring Agent",
  "operations.error.MONITORING_REBIND_IDENTITY_INVALID":
    "The previous server still exists or the Agent identity is ineligible. Check the original Agent and current server.",
  "operations.error.MONITORING_REBIND_OWNER_CONFLICT":
    "Another owner manages this Agent. Review its plugin instance and ownership.",
  "operations.error.MONITORING_REBIND_TARGET_INSTALLED":
    "This server already has an installed Agent. Open its details.",
  "operations.error.MONITORING_REBIND_INPUT_INVALID":
    "Select an existing Agent and verify its identity first.",
  "operations.error.MONITORING_REBIND_CHANGED":
    "The Agent configuration or server identity changed. Verify again before confirming.",
  "operations.error.MONITORING_REBIND_POLL_ACTIVE":
    "Monitoring collection is in progress. Verify and retry shortly.",
  "operations.error.MONITORING_REBIND_LIVE_REPORT_REQUIRED":
    "The original Agent must be running and return a live report. Check the connection and Agent service.",
  "operations.error.MONITORING_REBIND_EVIDENCE_INVALID":
    "The Agent configuration, binary or service could not be verified. Check connectivity and file permissions.",
  "operations.error.MONITORING_REBIND_RECOVERY_REQUIRED":
    "The original configuration has not been restored. Keep this operation record and retry recovery with its operation ID.",
  "operations.error.MONITORING_REBIND_RECOVERY_INVALID":
    "The recovery operation does not match this Agent or server. Check the original operation ID and preview revision.",
} as const;
