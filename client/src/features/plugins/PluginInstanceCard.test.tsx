import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginInstance } from "@/contracts/plugins";
import { renderToStaticMarkup } from "@/test/render";
import { PluginInstanceCard } from "./PluginInstanceCard";

const controls = vi.hoisted(() => new Map<string, { onClick: () => void; disabled?: boolean }>());
vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiButton: (props: {
    children: ReactNode;
    "data-ops-guide-action"?: string;
    onClick: () => void;
    disabled?: boolean;
  }) => {
    if (props["data-ops-guide-action"]) controls.set(props["data-ops-guide-action"], props);
    return <span>{props.children}</span>;
  },
  IqujiPopover: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  IqujiIconButton: (props: {
    label: string;
    "data-ops-guide-action"?: string;
    onClick: () => void;
    disabled?: boolean;
  }) => {
    if (props["data-ops-guide-action"]) controls.set(props["data-ops-guide-action"], props);
    return <span>{props.label}</span>;
  },
}));
vi.mock("@/shared/ui/operation-history", () => ({ OperationHistoryButton: () => null }));
const instance: PluginInstance = {
  id: "instance_example",
  serverId: "server_example",
  pluginId: "iquops-frps",
  packageId: "package_example",
  version: "1.0.0",
  status: "running",
  config: {},
  permissions: [],
};
beforeEach(() => controls.clear());

it("不在实例更多菜单重复显示已迁至侧栏标题的证书和 Agent 维护入口", () => {
  for (const pluginId of ["iquops-cert", "iquops-health"] as const) {
    const html = renderToStaticMarkup(
      <PluginInstanceCard
        instance={{ ...instance, pluginId }}
        title="示例服务器"
        canUpgrade={false}
        hasExtension={false}
        onOperation={vi.fn()}
        onExtension={vi.fn()}
      />,
    );
    expect(html).not.toContain("接管既有证书");
    expect(html).not.toContain("重绑定历史 Agent");
  }
});

it("维护入口保留实例授权目标，打开详情本身不执行操作", () => {
  const onOperation = vi.fn();
  renderToStaticMarkup(
    <PluginInstanceCard
      instance={instance}
      title="示例用途"
      compactHeader
      canUpgrade={false}
      hasExtension={false}
      onOperation={onOperation}
      onExtension={vi.fn()}
    />,
  );
  expect(onOperation).not.toHaveBeenCalled();
  expect(controls.get("plugin.upgrade")?.disabled).toBe(true);
  for (const [control, action] of [
    ["plugin.configure", "configure_plugin"],
    ["plugin.stop", "stop_plugin"],
    ["plugin.uninstall", "uninstall_plugin"],
  ]) {
    controls.get(control)?.onClick();
    expect(onOperation).toHaveBeenLastCalledWith(action, instance);
  }
});

describe("失败安装的恢复入口", () => {
  it("重试仍针对原实例，不把失败实例当成普通启动", () => {
    const failed = { ...instance, status: "failed", canRetryInstall: true };
    const onOperation = vi.fn();
    renderToStaticMarkup(
      <PluginInstanceCard
        instance={failed}
        title="示例用途"
        canUpgrade
        hasExtension={false}
        onOperation={onOperation}
        onExtension={vi.fn()}
      />,
    );
    expect(controls.has("plugin.start")).toBe(false);
    controls.get("plugin.install")?.onClick();
    expect(onOperation).toHaveBeenCalledWith("install_plugin", failed);
  });
});

it.each([
  ["stopped", "monitoring-agent", false],
  ["running", "legacy-health", false],
  ["failed", "monitoring-agent", true],
] as const)("监控实例 %s 从同一入口启用，保留原实例与授权目标", (status, runtimeKind, retry) => {
  const monitoring = {
    ...instance,
    pluginId: "iquops-health",
    status,
    canRetryInstall: retry,
    health: { runtimeKind },
  };
  const onOperation = vi.fn();
  const html = renderToStaticMarkup(
    <PluginInstanceCard
      instance={monitoring}
      title="服务器监控"
      canUpgrade={false}
      hasExtension={false}
      onOperation={onOperation}
      onExtension={vi.fn()}
    />,
  );
  expect(html).toContain("启用监控");
  expect(onOperation).not.toHaveBeenCalled();
  controls.get(retry ? "plugin.install" : "plugin.start")?.onClick();
  expect(onOperation).toHaveBeenCalledOnce();
  expect(onOperation).toHaveBeenCalledWith(retry ? "install_plugin" : "start_plugin", monitoring);
});

it.each([
  ["healthy", false],
  ["unavailable", true],
  ["stopped", true],
] as const)("监控实例仍在运行时依据 Agent 状态 %s 提供启用入口", (status, enabled) => {
  const monitoring = {
    ...instance,
    pluginId: "iquops-health",
    health: { runtimeKind: "monitoring-agent", status },
  };
  const onOperation = vi.fn();
  renderToStaticMarkup(
    <PluginInstanceCard
      instance={monitoring}
      title="服务器监控"
      canUpgrade={false}
      hasExtension={false}
      onOperation={onOperation}
      onExtension={vi.fn()}
    />,
  );
  expect(controls.has("plugin.start")).toBe(enabled);
  expect(controls.has("plugin.install")).toBe(false);
  expect(onOperation).not.toHaveBeenCalled();
});

it.each(["unverified", "stopped"])("恢复后 %s 的实例必须重新确认授权", (status) => {
  const restored = { ...instance, status, requiresReauthorization: status === "stopped" };
  const onOperation = vi.fn();
  renderToStaticMarkup(
    <PluginInstanceCard
      instance={restored}
      title="示例"
      canUpgrade
      hasExtension={false}
      onOperation={onOperation}
      onExtension={vi.fn()}
    />,
  );
  expect(controls.has("plugin.start")).toBe(false);
  expect(controls.get("plugin.upgrade")?.disabled).toBe(true);
  controls.get("plugin.configure")?.onClick();
  expect(onOperation).toHaveBeenCalledWith("configure_plugin", restored);
});
