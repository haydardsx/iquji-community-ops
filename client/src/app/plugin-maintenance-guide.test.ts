import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import * as navigation from "./automation-navigation";
import {
  existingPluginMaintenanceGuide,
  locatePluginMaintenance,
  openPluginInstanceMenu,
} from "./plugin-maintenance-guide";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));
type TestNode = {
  attrs: Record<string, string>;
  children: TestNode[];
  click: ReturnType<typeof vi.fn>;
  getAttribute: (key: string) => string;
  getClientRects: () => object[];
  closest: () => null;
  querySelectorAll: (selector: string) => TestNode[];
};
function node(attrs: Record<string, string>, children: TestNode[] = []): TestNode {
  return {
    attrs,
    children,
    click: vi.fn(),
    getAttribute: (key: string) => attrs[key],
    getClientRects: () => [{}],
    closest: () => null,
    querySelectorAll: (selector: string) =>
      children.filter((item) => Object.hasOwn(item.attrs, selector.slice(1, -1))),
  };
}
const args = {
  action: "plugin_stop",
  target: "server_one",
  instance: "instance_one",
  plugin: "iquops-frps",
};
let nodes: ReturnType<typeof node>[];
let scope: ReturnType<typeof node>;
let trigger: ReturnType<typeof node>;
let control: ReturnType<typeof node>;
beforeEach(() => {
  trigger = node({ "data-ops-guide-menu": "plugin.maintenance" });
  scope = node({ "data-ops-guide-object": "instance_one" }, [trigger]);
  control = node({ "data-ops-guide-action": "plugin.stop" });
  nodes = [scope];
  vi.stubGlobal("document", {
    querySelectorAll: (selector: string) =>
      nodes.filter((item) => Object.hasOwn(item.attrs, selector.slice(1, -1))),
  });
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
  vi.spyOn(navigation, "visibleDialog").mockReturnValue(false);
  vi.mocked(fetchJson).mockResolvedValue({
    items: [{ id: "instance_one", serverId: "server_one", pluginId: "iquops-frps" }],
  });
  liveControls.scopes.set("plugin-instances", () => ({
    target: "server_one",
    tab: "instances",
    facts: { instanceId: "instance_one", pluginId: "iquops-frps", ready: true },
  }));
});
afterEach(() => {
  liveControls.scopes.clear();
  liveControls.openers.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("插件更多菜单引导", () => {
  it("菜单关闭时定位本实例的更多入口，不点击或执行维护", async () => {
    expect(await existingPluginMaintenanceGuide(args)).toEqual({
      anchor: trigger,
      hint: "openMenu",
    });
    expect(trigger.click).not.toHaveBeenCalled();
    expect(control.click).not.toHaveBeenCalled();
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
  });
  it("菜单 portal 只按精确实例定位，同名其他实例动作不能替代", async () => {
    const otherControl = node({ "data-ops-guide-action": "plugin.stop" });
    nodes.push(node({ "data-ops-guide-instance-actions": "instance_other" }, [otherControl]));
    expect(locatePluginMaintenance(args, scope as unknown as HTMLElement)?.anchor).toBe(trigger);
    nodes.push(node({ "data-ops-guide-instance-actions": "instance_one" }, [control]));
    expect(await existingPluginMaintenanceGuide(args)).toEqual({
      anchor: control,
      hint: "pluginOperation",
    });
    expect(control.click).not.toHaveBeenCalled();
    expect(otherControl.click).not.toHaveBeenCalled();
  });
  it.each([
    { ...args, target: "server_other" },
    { ...args, plugin: "iquops-deploy" },
  ])("拒绝越界目标 $target / $plugin", async (input) => {
    await expect(existingPluginMaintenanceGuide(input)).rejects.toThrow(
      "AUTOMATION_OBJECT_UNAVAILABLE",
    );
    expect(trigger.click).not.toHaveBeenCalled();
  });
  it("已删除实例不继续使用旧 DOM 控件", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ items: [] });
    await expect(existingPluginMaintenanceGuide(args)).rejects.toThrow(
      "AUTOMATION_OBJECT_UNAVAILABLE",
    );
  });
  it("升级包必须属于当前实例插件，越界不选择版本", async () => {
    const choosePackage = vi.fn();
    liveControls.scopes.set("plugin-instances", () => ({
      target: "server_one",
      tab: "instances",
      facts: { instanceId: "instance_one", pluginId: "iquops-frps" },
      controls: { package: { run: choosePackage } },
    }));
    vi.mocked(fetchJson)
      .mockResolvedValueOnce({
        items: [{ id: "instance_one", serverId: "server_one", pluginId: "iquops-frps" }],
      })
      .mockResolvedValueOnce({
        items: [{ id: "package_other", manifest: { id: "iquops-deploy" } }],
      });
    await expect(
      existingPluginMaintenanceGuide({
        ...args,
        action: "plugin_upgrade",
        package: "package_other",
      }),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(choosePackage).not.toHaveBeenCalled();
  });
  it("读回实例期间选择改变后停止定位", async () => {
    vi.mocked(fetchJson).mockImplementationOnce(async () => {
      liveControls.scopes.set("plugin-instances", () => ({
        target: "server_other",
        tab: "instances",
        facts: { instanceId: "instance_other", pluginId: "iquops-frps" },
      }));
      return { items: [{ id: "instance_one", serverId: "server_one", pluginId: "iquops-frps" }] };
    });
    await expect(existingPluginMaintenanceGuide(args)).rejects.toThrow(
      "AUTOMATION_OBJECT_UNAVAILABLE",
    );
  });
  it("其他编辑弹层仍阻止引导，不能借维护菜单绕过", async () => {
    vi.mocked(navigation.visibleDialog).mockReturnValue(true);
    await expect(existingPluginMaintenanceGuide(args)).rejects.toThrow("AUTOMATION_DRAFT_ACTIVE");
  });
});

describe("实例专项维护菜单", () => {
  const instance = { id: "instance_one", serverId: "server_one", pluginId: "iquops-frps" };
  it("仅打开绑定实例的菜单，保留动作交由用户确认", async () => {
    vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
      if (!predicate()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    });
    const menu = node({ "data-ops-guide-instance-actions": instance.id }, [control]);
    const open = vi.fn(() => {
      nodes.push(menu);
    });
    liveControls.openers.set(`plugin.maintenance/${instance.id}`, open);
    expect(await openPluginInstanceMenu(instance)).toBe(menu);
    expect(open).toHaveBeenCalledOnce();
    expect(control.click).not.toHaveBeenCalled();
    expect(fetchJson).not.toHaveBeenCalled();
  });
  it("目标切换后旧菜单 opener 不能被调用", async () => {
    vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
      if (!predicate()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
    });
    const open = vi.fn();
    liveControls.openers.set(`plugin.maintenance/${instance.id}`, open);
    await expect(openPluginInstanceMenu({ ...instance, serverId: "other_server" })).rejects.toThrow(
      "AUTOMATION_OBJECT_UNAVAILABLE",
    );
    expect(open).not.toHaveBeenCalled();
  });
});
