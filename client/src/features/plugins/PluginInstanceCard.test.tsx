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

it("维护入口保留实例授权目标，打开详情本身不执行操作", () => {
  const onOperation = vi.fn();
  renderToStaticMarkup(
    <PluginInstanceCard
      instance={instance}
      serverName="示例服务器"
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
        serverName="示例服务器"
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
