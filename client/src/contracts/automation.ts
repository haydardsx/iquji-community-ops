import certificateCommands from "../../../server/internal/automation/certificate-commands.json";
import certificateHandoverCommands from "../../../server/internal/automation/certificate-handover-commands.json";
import base from "../../../server/internal/automation/commands.json";
import deploymentCommands from "../../../server/internal/automation/deployment-commands.json";
import monitoringRebindCommands from "../../../server/internal/automation/monitoring-rebind-commands.json";
import pluginCommands from "../../../server/internal/automation/plugin-commands.json";
import secretCommands from "../../../server/internal/automation/secret-commands.json";
import tunnelCommands from "../../../server/internal/automation/tunnel-commands.json";
import workspaceCommands from "../../../server/internal/automation/workspace-commands.json";
export const commands = [
  ...monitoringRebindCommands,
  ...base.commands,
  ...pluginCommands,
  ...secretCommands,
  ...deploymentCommands,
  ...workspaceCommands,
  ...tunnelCommands,
  ...certificateCommands,
  ...certificateHandoverCommands,
];
export const limits = base.limits;
export default { ...base, commands };
