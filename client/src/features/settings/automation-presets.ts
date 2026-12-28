import {
  type Command,
  emptyPermission,
  exactPluginTarget,
  type Mode,
  type PolicyDraft,
  type Scope,
} from "./automation-permissions";

export type PermissionPreset = "guide" | "readonly" | "operations" | "custom";

// 明确列出可批量授权的查询，新增命令不因无需确认就自动进入模板。
const readCommands = new Set([
  "command_catalog",
  "monitoring_summary",
  "projects_list",
  "servers_list",
  "server_deployments",
  "tunnels_list",
  "templates_list",
  "application_runtime",
  "container_logs",
  "operation_get",
  "application_generations",
  "server_shared_environment",
  "plugin_packages",
  "plugin_instances",
  "gateway_health",
  "certificate_accounts",
  "deployment_list",
  "deployment_get",
  "secret_tags",
  "release_check",
]);

const guideQueries = new Set([
  "command_catalog",
  "projects_list",
  "servers_list",
  "tunnels_list",
  "templates_list",
  "page_state",
  "tutorial_list",
  "tutorial_state",
]);

const routineCommands = new Set([
  "server_deployments_refresh",
  "application_release",
  "application_restart",
]);

function presetMode(command: Command, preset: PermissionPreset): Mode | undefined {
  if (preset === "guide") {
    if (guideQueries.has(command.name)) return "direct";
    return command.guide ? "guide" : undefined;
  }
  if (readCommands.has(command.name) && !command.confirm) return "direct";
  if (preset === "operations" && routineCommands.has(command.name)) return "direct";
  return undefined;
}

function presetScope(draft: PolicyDraft, command: string, mode: Mode): Scope {
  const scopes = draft[command];
  const previous = scopes?.[mode] ?? scopes?.[mode === "direct" ? "guide" : "direct"];
  const scope = { ...(previous ?? emptyPermission), exceptions: "" };
  // 更新查询仅接受工作区目标，模板也使用同一精确范围。
  if (command === "release_check" && !previous) {
    return { ...scope, limited: true, targets: "workspace" };
  }
  return scope;
}

/** 模板只填充待保存草稿，保留已有目标限制，不产生免确认授权。 */
export function applyPermissionPreset(
  draft: PolicyDraft,
  commands: Command[],
  preset: PermissionPreset,
): PolicyDraft {
  if (preset === "custom") return draft;
  const next: PolicyDraft = {};
  for (const command of commands) {
    if (command.name === "action_guide") continue;
    const mode = presetMode(command, preset);
    if (!mode) continue;
    const scope = presetScope(draft, command.name, mode);
    // 仅复用已明确选择的对象。模板不能替用户授予全部资产或服务器的权限。
    if (exactPluginTarget(command.name) && (!scope.limited || !scope.targets.trim())) continue;
    next[command.name] = { [mode]: scope };
  }
  return next;
}
