import { describe, expect, it } from "vitest";
import { commands } from "@/contracts/automation";
import { type Command, policyDraft, policyPayload } from "./automation-permissions";
import { applyPermissionPreset } from "./automation-presets";

describe("MCP 权限模板", () => {
  it("不改变新客户端最小默认权限，自定义保留当前草稿", () => {
    const draft = policyDraft();
    expect(policyPayload(draft).permissions).toEqual([
      { command: "command_catalog", mode: "direct", targets: [] },
    ]);
    expect(applyPermissionPreset(draft, commands, "custom")).toBe(draft);
  });

  it("仅引导模板只能引导业务操作，不能直接执行发布或卸载", () => {
    const draft = applyPermissionPreset(policyDraft(), commands, "guide");
    expect(draft.application_release).toHaveProperty("guide");
    expect(draft.application_release).not.toHaveProperty("direct");
    expect(draft.plugin_uninstall).toHaveProperty("guide");
    expect(draft.plugin_uninstall).not.toHaveProperty("direct");
    expect(draft.action_guide).toBeUndefined();
    expect(draft.server_deployment_adopt).toBeUndefined();
    expect(draft.plugin_asset_read).toBeUndefined();
    expect(policyPayload(draft).valid).toBe(true);
    for (const command of commands.filter((item) => item.confirm)) {
      expect(draft[command.name]?.direct).toBeUndefined();
    }
  });

  it("模板只复用已有的接管和资产目标，撤掉直接操作及免确认", () => {
    const original = policyDraft({
      id: "client_demo",
      name: "示例客户端",
      permissions: [
        { command: "server_deployment_adopt", mode: "direct", targets: ["server_demo"] },
        { command: "plugin_asset_read", mode: "direct", targets: ["application:app_demo"] },
      ],
      rules: [{ command: "server_deployment_adopt", target: "server_demo" }],
    });
    const draft = applyPermissionPreset(original, commands, "guide");
    expect(draft.server_deployment_adopt?.guide?.targets).toBe("server_demo");
    expect(draft.plugin_asset_read?.guide?.targets).toBe("application:app_demo");
    expect(policyPayload(draft)).toMatchObject({ valid: true, rules: [] });
  });

  it("只读模板不包含自定义日志执行或未知命令，更新查询限定工作区", () => {
    const unknown: Command = {
      name: "future_action",
      group: "data",
      description: "尚未审查的新命令",
      fields: [],
      required: [],
      confirm: false,
    };
    const draft = applyPermissionPreset(policyDraft(), [...commands, unknown], "readonly");
    expect(draft.container_logs).toHaveProperty("direct");
    expect(draft.application_logs).toBeUndefined();
    expect(draft.future_action).toBeUndefined();
    expect(draft.release_check?.direct).toEqual({
      limited: true,
      targets: "workspace",
      exceptions: "",
    });
    for (const command of commands.filter((item) => item.confirm)) {
      expect(draft[command.name]).toBeUndefined();
    }
  });

  it("日常运维只增加探测、发布和重启，不授权高危维护且不跳过确认", () => {
    const draft = applyPermissionPreset(policyDraft(), commands, "operations");
    for (const name of [
      "application_release",
      "application_restart",
      "server_deployments_refresh",
    ]) {
      expect(draft[name]).toHaveProperty("direct");
    }
    for (const name of [
      "application_generation_cleanup",
      "plugin_install",
      "plugin_uninstall",
      "plugin_invoke",
      "certificate_handover",
      "form_submit",
    ]) {
      expect(draft[name]).toBeUndefined();
    }
    expect(policyPayload(draft).rules).toEqual([]);
  });

  it("切换模板保留引导及直接操作的精确范围，清除免确认且不改原草稿", () => {
    const draft = policyDraft({
      id: "client_demo",
      name: "示例客户端",
      permissions: [
        { command: "application_release", mode: "guide", targets: ["app_demo"] },
        { command: "application_restart", mode: "direct", targets: ["app_other"] },
      ],
      rules: [{ command: "application_restart", target: "app_other" }],
    });
    const next = applyPermissionPreset(draft, commands, "operations");
    const payload = policyPayload(next);
    expect(payload.permissions).toContainEqual({
      command: "application_release",
      mode: "direct",
      targets: ["app_demo"],
    });
    expect(payload.permissions).toContainEqual({
      command: "application_restart",
      mode: "direct",
      targets: ["app_other"],
    });
    expect(payload.rules).toEqual([]);
    expect(draft.application_restart?.direct?.exceptions).toBe("app_other");
    expect(draft.application_release?.direct).toBeUndefined();
    const guided = applyPermissionPreset(next, commands, "guide");
    expect(guided.application_release?.guide?.targets).toBe("app_demo");
    expect(guided.application_release?.direct).toBeUndefined();
  });
});
