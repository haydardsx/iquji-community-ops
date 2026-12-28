import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import * as api from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import * as contextModule from "./action-guide-context";
import * as navigation from "./automation-navigation";
import { certificateHandoverGuide } from "./certificate-handover-guide";
import { domainCertificateGuide } from "./domain-certificate-guide";
import { monitoringRebindGuide } from "./monitoring-rebind-guide";

const click = vi.fn();
const node = (attributes: Record<string, string>) =>
  ({
    getAttribute: (key: string) => attributes[key] ?? null,
    getClientRects: () => [{}],
    closest: () => null,
    click,
  }) as unknown as HTMLElement;
const root = node({ "data-ops-guide-object": "certificate-example" });
let row: HTMLElement;
let bind: HTMLElement;
const input = {
  a: {
    action: "domain_certificate_bind",
    target: "domain-example",
    certificate: "certificate-example",
  },
  pages: workspacePages,
  owner: "client-example",
};

beforeEach(() => {
  liveControls.scopes.delete("plugin-sidebar-maintenance");
  row = node({
    "data-ops-guide-domain": "domain-example",
    "data-ops-guide-current-certificate": "",
  });
  bind = node({ "data-ops-guide-certificate": "certificate-example" });
  vi.spyOn(contextModule, "free").mockImplementation(() => {});
  vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
    if (!predicate()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  });
  vi.spyOn(contextModule, "tagged").mockImplementation((attribute, key) => {
    if (attribute === "data-ops-guide-object" && key === "certificate-example") return root;
    if (attribute === "data-ops-guide-domain" && key === "domain-example") return row;
    if (attribute === "data-ops-guide-action" && key === "certificate.bind") return bind;
    return undefined;
  });
  vi.spyOn(api, "fetchJson").mockImplementation(async (path) =>
    path === "secrets/domains"
      ? { items: [{ id: "domain-example", name: "app.example.invalid" }] }
      : {
          items: [{ id: "certificate-example", domains: ["app.example.invalid"], status: "valid" }],
        },
  );
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
});
afterEach(() => {
  liveControls.scopes.delete("plugin-sidebar-maintenance");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  click.mockReset();
});

describe("域名证书绑定引导", () => {
  it("只定位指定域名与证书的绑定控件，不保存或点击", async () => {
    const result = await domainCertificateGuide(input);
    expect(result.anchor).toBe(bind);
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      {
        page: "plugins",
        plugin: "iquops-cert",
        tab: "certificates",
        domain: "domain-example",
        target: "certificate-example",
      },
      workspacePages,
      expect.any(Function),
    );
    expect(click).not.toHaveBeenCalled();
    expect(vi.mocked(api.fetchJson).mock.calls.every((args) => args.length === 1)).toBe(true);
  });
  it("证书不覆盖目标域名时拒绝导航", async () => {
    vi.mocked(api.fetchJson).mockImplementation(async (path) =>
      path === "secrets/domains"
        ? { items: [{ id: "domain-example", name: "different.example.invalid" }] }
        : { items: [{ id: "certificate-example", domains: ["app.example.invalid"] }] },
    );
    await expect(domainCertificateGuide(input)).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
  });
  it("页面绑定已变化时不误定位原操作", async () => {
    row = node({
      "data-ops-guide-domain": "domain-example",
      "data-ops-guide-current-certificate": "certificate-other",
    });
    await expect(domainCertificateGuide(input)).rejects.toThrow("AUTOMATION_TARGET_UNAVAILABLE");
  });
});

describe("既有证书接管引导", () => {
  it.each([
    "certificate_handover_preview",
    "certificate_handover",
  ])("%s 只定位精确服务器的预检按钮", async (action) => {
    const instance = {
      id: "instance-example",
      serverId: "server-example",
      pluginId: "iquops-cert",
      status: "running",
    };
    vi.mocked(api.fetchJson).mockResolvedValue({ items: [instance] });
    liveControls.scopes.set("plugin-sidebar-maintenance", () => ({
      target: instance.serverId,
      tab: "instances",
      facts: { instanceId: instance.id, pluginId: instance.pluginId },
    }));
    const preview = node({
      "data-ops-guide-action": "certificate.handover.preview",
      "data-ops-guide-instance": instance.id,
      "data-ops-guide-server": instance.serverId,
    });
    vi.mocked(contextModule.tagged).mockImplementation((attribute, key) =>
      attribute === "data-ops-guide-open" && key === "certificate.handover.preview/server-example"
        ? preview
        : undefined,
    );
    const result = await certificateHandoverGuide({
      ...input,
      a: { action, target: instance.serverId },
    });
    expect(result.anchor).toBe(preview);
    expect(api.fetchJson).toHaveBeenCalledExactlyOnceWith("servers/server-example/plugins");
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      {
        page: "plugins",
        plugin: "iquops-cert",
        tab: "certificates",
        target: instance.serverId,
        instance: instance.id,
      },
      workspacePages,
      expect.any(Function),
    );
    expect(click).not.toHaveBeenCalled();
  });

  it("当前实例不符时不定位证书侧栏动作", async () => {
    const instance = {
      id: "instance-example",
      serverId: "server-example",
      pluginId: "iquops-cert",
      status: "running",
    };
    vi.mocked(api.fetchJson).mockResolvedValue({ items: [instance] });
    liveControls.scopes.set("plugin-sidebar-maintenance", () => ({
      target: instance.serverId,
      tab: "instances",
      facts: { instanceId: "instance-other", pluginId: instance.pluginId },
    }));
    const preview = node({
      "data-ops-guide-action": "certificate.handover.preview",
      "data-ops-guide-instance": instance.id,
      "data-ops-guide-server": instance.serverId,
    });
    vi.mocked(contextModule.tagged).mockImplementation((attribute, key) =>
      attribute === "data-ops-guide-open" && key === "certificate.handover.preview/server-example"
        ? preview
        : undefined,
    );
    await expect(
      certificateHandoverGuide({
        ...input,
        a: { action: "certificate_handover_preview", target: instance.serverId },
      }),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(click).not.toHaveBeenCalled();
  });

  it("不以其他服务器的实例替代已授权目标", async () => {
    vi.mocked(api.fetchJson).mockResolvedValue({
      items: [
        {
          id: "other-instance",
          serverId: "other-server",
          pluginId: "iquops-cert",
          status: "running",
        },
      ],
    });
    await expect(
      certificateHandoverGuide({
        ...input,
        a: { action: "certificate_handover", target: "server-example" },
      }),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});

describe("历史 Agent 重绑定引导", () => {
  it("只打开精确监控实例菜单并定位重绑定，不读取或提交身份变更", async () => {
    const instance = {
      id: "monitor-example",
      serverId: "server-example",
      pluginId: "iquops-health",
      status: "running",
    };
    vi.mocked(api.fetchJson).mockResolvedValue({ items: [instance] });
    liveControls.scopes.set("plugin-sidebar-maintenance", () => ({
      target: instance.serverId,
      tab: "instances",
      facts: { instanceId: instance.id, pluginId: instance.pluginId },
    }));
    const rebind = node({
      "data-ops-guide-instance": instance.id,
      "data-ops-guide-server": instance.serverId,
    });
    vi.mocked(contextModule.tagged).mockImplementation((attribute, key) =>
      attribute === "data-ops-guide-action" && key === "monitoring.rebind" ? rebind : undefined,
    );
    const located = await monitoringRebindGuide({
      ...input,
      a: { action: "monitoring_agent_rebind", target: instance.serverId },
    });
    expect(located.anchor).toBe(rebind);
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      {
        page: "plugins",
        plugin: "iquops-health",
        tab: "monitoring",
        target: instance.serverId,
        instance: instance.id,
      },
      workspacePages,
      expect.any(Function),
    );
    expect(api.fetchJson).toHaveBeenCalledExactlyOnceWith("servers/server-example/plugins");
    expect(click).not.toHaveBeenCalled();
  });

  it("当前服务器不符时不定位监控侧栏动作", async () => {
    const instance = {
      id: "monitor-example",
      serverId: "server-example",
      pluginId: "iquops-health",
      status: "running",
    };
    vi.mocked(api.fetchJson).mockResolvedValue({ items: [instance] });
    liveControls.scopes.set("plugin-sidebar-maintenance", () => ({
      target: "server-other",
      tab: "instances",
      facts: { instanceId: instance.id, pluginId: instance.pluginId },
    }));
    const rebind = node({
      "data-ops-guide-server": instance.serverId,
      "data-ops-guide-instance": instance.id,
    });
    vi.mocked(contextModule.tagged).mockImplementation((attribute, key) =>
      attribute === "data-ops-guide-action" && key === "monitoring.rebind" ? rebind : undefined,
    );
    await expect(
      monitoringRebindGuide({
        ...input,
        a: { action: "monitoring_agent_rebind", target: instance.serverId },
      }),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(click).not.toHaveBeenCalled();
  });
  it("目标服务器无监控实例时不以其他实例替代", async () => {
    vi.mocked(api.fetchJson).mockResolvedValue({
      items: [{ id: "monitor-other", serverId: "server-other", pluginId: "iquops-health" }],
    });
    await expect(
      monitoringRebindGuide({
        ...input,
        a: { action: "monitoring_agent_rebind", target: "server-example" },
      }),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
  });
});
