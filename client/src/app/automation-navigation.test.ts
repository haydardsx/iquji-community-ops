import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import { bundledWorkspaces } from "@/features/plugins/workspace-registry";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import {
  ensureAutomationFormTarget,
  jenkinsAutomationParent,
  navigateAutomationPage,
} from "./automation-navigation";
import { router } from "./router";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));

const packages = bundledWorkspaces.map((entry) => ({
  id: `${entry.id}@1`,
  builtin: true,
  manifest: { id: entry.id, capabilities: [entry.capability] },
}));

beforeEach(() => {
  vi.spyOn(router, "navigate").mockResolvedValue(undefined);
  vi.mocked(fetchJson).mockImplementation(async (path) => {
    if (path === "platform/plugins") return { items: packages };
    if (path === "platform/plugin-instances")
      return {
        items: [
          { id: "instance_one", pluginId: "iquops-tinyslb", serverId: "server_one" },
          { id: "cert_owner", pluginId: "iquops-cert", serverId: "server_one" },
          { id: "frps_one", pluginId: "iquops-frps", serverId: "server_one" },
          { id: "monitor_one", pluginId: "iquops-health", serverId: "server_one" },
        ].map((item) => ({ ...item, packageId: `${item.pluginId}@1` })),
      };
    if (path === "servers/tunnels") return { items: [{ id: "tunnel_one" }] };
    if (path === "projects/project_one/applications") return { items: [{ id: "app_one" }] };
    if (path === "projects/project_two/applications") return { items: [] };
    if (path === "deployments/deployment_one")
      return { id: "deployment_one", applicationId: "app_one", projectId: "project_one" };
    if (path === "servers") return { items: [{ id: "server_one" }, { id: "server_two" }] };
    if (path === "platform/certificate-accounts") return { items: [{ id: "account_one" }] };
    if (path === "projects") return { items: [{ id: "project_one", applicationIds: ["app_one"] }] };
    if (path === "secrets/certificates")
      return {
        items: [
          { id: "certificate_one", signingPluginInstanceId: "cert_owner" },
          { id: "certificate_other", signingPluginInstanceId: "other_owner" },
        ],
      };
    throw Error(`Unexpected request: ${path}`);
  });
  liveControls.scopes.set("plugins", () => ({
    target: "server_one",
    tab: "instances",
    facts: { pluginId: "iquops-tinyslb", instanceId: "instance_one" },
  }));
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  liveControls.scopes.clear();
});

describe("插件页面导航的授权目标", () => {
  it("未指定插件或目标不明确时拒绝，不使用默认网关", async () => {
    const cases: Record<string, string>[] = [
      {},
      { tab: "instances", target: "server_one" },
      { tab: "instances", target: "server_two" },
      { tab: "access" },
      { tab: "deployments" },
      { plugin: "missing" },
    ];
    for (const extra of cases) {
      await expect(
        navigateAutomationPage({ page: "plugins", ...extra }, workspacePages, () => {}),
      ).rejects.toThrow(/AUTOMATION_(ARGUMENT_REQUIRED|OBJECT_UNAVAILABLE)/);
    }
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it("旧网关入口缺失、停用、缺少能力或已由其他来源替换时拒绝", async () => {
    const rest = packages.filter((item) => item.manifest.id !== "iquops-tinyslb");
    const gateway = packages.find((item) => item.manifest.id === "iquops-tinyslb");
    const alternative = {
      id: "example-gateway@1",
      builtin: false,
      manifest: { id: "example-gateway", capabilities: ["gateway"] },
    };
    for (const other of [
      [],
      [{ ...gateway, choice: "disabled" }],
      [{ ...gateway, builtin: false }],
      [{ ...gateway, manifest: { id: "iquops-tinyslb", capabilities: [] } }],
    ]) {
      vi.mocked(fetchJson).mockResolvedValueOnce({ items: [...rest, alternative, ...other] });
      await expect(
        navigateAutomationPage(
          { page: "plugins", tab: "gateway", target: "server_one" },
          workspacePages,
          () => {},
        ),
      ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    }
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it("只有一个有效实例时按目标服务器定位第三方插件，旧版本缺失时拒绝", async () => {
    const pluginId = "example-publisher";
    const instance = {
      id: "publisher",
      serverId: "server_two",
      pluginId,
      packageId: "publisher@1",
    };
    liveControls.scopes.set("plugins", () => ({
      target: "server_two",
      tab: "instances",
      facts: { pluginId, instanceId: instance.id },
    }));
    const args = { page: "plugins", target: "server_two", tab: "instances" };
    for (const id of ["publisher@1", "publisher@2"]) {
      vi.mocked(fetchJson)
        .mockResolvedValueOnce({
          items: [
            {
              id,
              builtin: false,
              manifest: { id: pluginId, capabilities: ["application-deployment"] },
            },
          ],
        })
        .mockResolvedValueOnce({ items: [instance] });
      const request = navigateAutomationPage(args, workspacePages, () => {});
      if (id === instance.packageId) await request;
      else await expect(request).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    }
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: { pluginId, instanceId: "publisher", tab: "instances", serverId: "server_two" },
    });
  });
  it("旧隧道页只兼容原目标，不能混入另一插件或选择其他隧道", async () => {
    const select = vi.fn();
    liveControls.scopes.set("plugins", () => ({
      target: "tunnel_one",
      tab: "tunnels",
      facts: { pluginId: "iquops-frps" },
    }));
    liveControls.scopes.set("tunnels-detail", () => ({
      target: "tunnel_two",
      tab: "history",
      select,
    }));
    const args = { page: "tunnels", target: "tunnel_one", tab: "history" };
    await expect(
      navigateAutomationPage({ ...args, plugin: "iquops-deploy" }, workspacePages, () => {}),
    ).rejects.toThrow("AUTOMATION_ARGUMENT_INVALID");
    expect(router.navigate).not.toHaveBeenCalled();
    await expect(navigateAutomationPage(args, workspacePages, () => {})).rejects.toThrow(
      "AUTOMATION_OBJECT_REQUIRED",
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: { pluginId: "iquops-frps", tab: "tunnels", tunnelId: "tunnel_one" },
    });
    expect(select).not.toHaveBeenCalled();
  });
  it("旧应用探活链接转到服务器监控，保留服务器与实例身份", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "monitoring",
      facts: { pluginId: "iquops-health", instanceId: "monitor_one" },
    }));
    await navigateAutomationPage(
      {
        page: "plugins",
        plugin: "iquops-health",
        tab: "readiness",
        target: "server_one",
        instance: "monitor_one",
      },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-health",
        tab: "monitoring",
        serverId: "server_one",
        instanceId: "monitor_one",
      },
    });
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
  });
  it("签发账户按账户资产定位，不将其误作服务器或插件实例", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "account_one",
      tab: "accounts",
      facts: { pluginId: "iquops-cert" },
    }));
    await navigateAutomationPage(
      { page: "plugins", plugin: "iquops-cert", tab: "accounts", target: "account_one" },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: { pluginId: "iquops-cert", tab: "accounts", accountId: "account_one" },
    });
    expect(fetchJson).not.toHaveBeenCalledWith("servers");
    await expect(
      navigateAutomationPage(
        { page: "plugins", plugin: "iquops-cert", tab: "accounts", target: "server_one" },
        workspacePages,
        () => {},
      ),
    ).rejects.toThrow("AUTOMATION_OBJECT_DELETED");
  });
  it("Jenkins表单仅能复用明确选中同一服务器的部署父抽屉", () => {
    const drawer = {};
    const selected = { getAttribute: () => "server_one" };
    const panel = {
      getClientRects: () => [{}],
      closest: (selector: string) => (selector === '[role="dialog"]' ? drawer : null),
      querySelectorAll: () => [selected],
    };
    vi.stubGlobal("document", { querySelectorAll: () => [panel] });
    try {
      liveControls.scopes.set("plugins", () => ({
        target: "server_one",
        tab: "instances",
        facts: { pluginId: "iquops-deploy", drawer: "install" },
      }));
      expect(jenkinsAutomationParent("server.jenkins.bind/server_one")).toBe(drawer);
      expect(jenkinsAutomationParent("server.jenkins.unbind/server_one")).toBe(drawer);
      expect(() => jenkinsAutomationParent("server.jenkins.bind/server_two")).toThrow(
        "AUTOMATION_OBJECT_REQUIRED",
      );
      liveControls.scopes.set("plugins", () => ({
        target: "server_one",
        tab: "instances",
        facts: { pluginId: "iquops-tinyslb", drawer: "install" },
      }));
      expect(() => jenkinsAutomationParent("server.jenkins.bind/server_one")).toThrow(
        "AUTOMATION_OBJECT_REQUIRED",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("旧 FRPS 服务页转到实例页，保留服务器和实例授权，不触发安装", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "instances",
      facts: { pluginId: "iquops-frps", instanceId: "frps_one" },
    }));
    const args = {
      page: "plugins",
      plugin: "iquops-frps",
      tab: "frps",
      target: "server_one",
      instance: "frps_one",
    };
    await navigateAutomationPage(args, workspacePages, () => {});
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-frps",
        tab: "instances",
        serverId: "server_one",
        instanceId: "frps_one",
      },
    });
    expect(fetchJson).toHaveBeenCalledTimes(3);
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
    vi.mocked(router.navigate).mockClear();
    await expect(
      navigateAutomationPage({ ...args, target: "server_two" }, workspacePages, () => {}),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    await expect(
      navigateAutomationPage(
        { page: "plugins", plugin: "iquops-tinyslb", tab: "frps" },
        workspacePages,
        () => {},
      ),
    ).rejects.toThrow("AUTOMATION_PAGE_INVALID");
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it.each([
    ["application.published-ports", "config"],
    ["application.source", "source"],
  ])("%s 的直接操作与引导共用精确部署目标检查", (form, section) => {
    const workspace = {
      target: "app_one",
      tab: "deployments",
      facts: { pluginId: "iquops-deploy", section },
    };
    liveControls.scopes.set("plugins", () => workspace);
    expect(() => ensureAutomationFormTarget(form)).toThrow("AUTOMATION_OBJECT_REQUIRED");
    liveControls.scopes.set("application-detail", () => ({ target: "app_one", tab: "logs" }));
    expect(() => ensureAutomationFormTarget(form)).toThrow("AUTOMATION_OBJECT_REQUIRED");
    liveControls.scopes.set("application-detail", () => ({ target: "app_one", tab: section }));
    expect(ensureAutomationFormTarget(form)).toBe("app_one");
    expect(ensureAutomationFormTarget(`${form}/app_one`)).toBe("app_one");
    expect(() => ensureAutomationFormTarget(`${form}/app_two`)).toThrow(
      "AUTOMATION_OBJECT_REQUIRED",
    );
    for (const wrong of [
      { ...workspace, target: "iquops-deploy" },
      { ...workspace, target: "app_two" },
      { ...workspace, tab: "cluster" },
      { ...workspace, facts: { ...workspace.facts, pluginId: "iquops-cert" } },
    ]) {
      liveControls.scopes.set("plugins", () => wrong);
      expect(() => ensureAutomationFormTarget(form)).toThrow("AUTOMATION_OBJECT_REQUIRED");
    }
  });
  it("旧网关状态导航进入服务器与实例并保留授权目标", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "access",
      facts: { pluginId: "iquops-tinyslb", section: "gateway" },
    }));
    await navigateAutomationPage(
      { page: "plugins", tab: "gateway", target: "server_one" },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-tinyslb",
        tab: "access",
        section: "gateway",
        serverId: "server_one",
      },
    });
  });

  it("证书导航分别核验服务器授权和签发实例归属", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "certificates",
      facts: { pluginId: "iquops-cert", instanceId: "cert_owner" },
    }));
    const args = {
      page: "plugins",
      tab: "certificates",
      instance: "cert_owner",
      target: "server_one",
      certificate: "certificate_one",
    };
    await navigateAutomationPage(args, workspacePages, () => {});
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-cert",
        tab: "certificates",
        instanceId: "cert_owner",
        serverId: "server_one",
        certificateId: "certificate_one",
      },
    });
    vi.mocked(router.navigate).mockClear();
    await expect(
      navigateAutomationPage(
        { ...args, certificate: "certificate_other" },
        workspacePages,
        () => {},
      ),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it("实例导航保留获准的服务器身份", async () => {
    await navigateAutomationPage(
      { page: "plugins", tab: "instances", instance: "instance_one", target: "server_one" },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-tinyslb",
        tab: "instances",
        instanceId: "instance_one",
        serverId: "server_one",
      },
    });
  });

  it.each(["server_two", ""])("拒绝以 %s 跳转到另一个实例所属服务器", async (target) => {
    await expect(
      navigateAutomationPage(
        { page: "plugins", tab: "instances", instance: "instance_one", target },
        workspacePages,
        () => {},
      ),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it("应用入口不能重解释为服务器或另一个项目的授权", async () => {
    for (const args of [
      { target: "project_two", tab: "access" },
      { target: "project_one", tab: "cluster" },
    ]) {
      await expect(
        navigateAutomationPage(
          { page: "plugins", plugin: "iquops-tinyslb", application: "app_one", ...args },
          workspacePages,
          () => {},
        ),
      ).rejects.toThrow(/AUTOMATION_(ARGUMENT_INVALID|OBJECT_DELETED)/);
    }
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it("按部署核验项目与应用归属，未知归属不会回退默认应用", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "deployment_one",
      tab: "deployments",
      facts: { pluginId: "iquops-deploy", section: "logs" },
    }));
    liveControls.scopes.set("deployment-workspace", () => ({
      target: "deployment_one",
      tab: "deployments",
      facts: { section: "logs" },
    }));
    const args = {
      page: "plugins",
      plugin: "iquops-deploy",
      tab: "deployments",
      section: "logs",
      target: "project_one",
      application: "app_one",
      deployment: "deployment_one",
    };
    await navigateAutomationPage(args, workspacePages, () => {});
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-deploy",
        tab: "deployments",
        section: "logs",
        projectId: "project_one",
        applicationId: "app_one",
        deploymentId: "deployment_one",
      },
    });
    vi.mocked(router.navigate).mockClear();
    for (const extra of [{ application: "app_two" }, { target: "project_two" }]) {
      await expect(
        navigateAutomationPage({ ...args, ...extra }, workspacePages, () => {}),
      ).rejects.toThrow("AUTOMATION_ARGUMENT_INVALID");
    }
    expect(router.navigate).not.toHaveBeenCalled();
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
  });
  it("旧网关 Jenkins 引导保留已授权服务器且不使用其他服务器实例", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "instances",
      facts: { pluginId: "iquops-deploy", section: "jenkins-access" },
    }));
    const args = {
      page: "plugins",
      plugin: "iquops-tinyslb",
      tab: "access",
      section: "jenkins",
      target: "server_one",
      instance: "instance_one",
    };
    await navigateAutomationPage(args, workspacePages, () => {});
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-deploy",
        tab: "instances",
        section: "jenkins-access",
        serverId: "server_one",
      },
    });
    vi.mocked(router.navigate).mockClear();
    await expect(
      navigateAutomationPage({ ...args, target: "server_two" }, workspacePages, () => {}),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(router.navigate).not.toHaveBeenCalled();
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
  });
  it("旧 Jenkins 深链保留服务器并进入部署实例，应用资产不再接受运行时页签", async () => {
    liveControls.scopes.set("plugins", () => ({
      target: "server_one",
      tab: "instances",
      facts: { pluginId: "iquops-deploy", section: "jenkins-access" },
    }));
    await navigateAutomationPage(
      { page: "plugins", plugin: "iquops-deploy", tab: "jenkins", target: "server_one" },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        pluginId: "iquops-deploy",
        tab: "instances",
        section: "jenkins-access",
        serverId: "server_one",
      },
    });
    await expect(
      navigateAutomationPage(
        { page: "projects", target: "project_one", application: "app_one", tab: "runtime" },
        workspacePages,
        () => {},
      ),
    ).rejects.toThrow("AUTOMATION_PAGE_INVALID");
  });
  it("应用资产页只读取资产，不隐式进入任何部署", async () => {
    liveControls.scopes.set("projects", () => ({ target: "project_one", tab: "applications" }));
    liveControls.scopes.set("application-asset", () => ({
      target: "app_one",
      tab: "applications",
    }));
    await navigateAutomationPage(
      { page: "projects", target: "project_one", application: "app_one" },
      workspacePages,
      () => {},
    );
    expect(router.navigate).toHaveBeenCalledWith({
      to: "/projects",
      search: { projectId: "project_one", applicationId: "app_one" },
      hash: undefined,
    });
    expect(vi.mocked(fetchJson).mock.calls.some(([path]) => path.startsWith("deployments"))).toBe(
      false,
    );
  });
  it.each(["domains", "secrets"])("%s 资产页按明确身份打开详情，失效资产不回退", async (page) => {
    vi.mocked(fetchJson).mockResolvedValue({ items: [{ id: "asset_one" }] });
    let target = page;
    const details = vi.fn((id: string) => {
      target = id;
    });
    liveControls.scopes.set(page, () => ({
      target,
      tab: "",
      facts: { ready: true },
      controls: { details: { run: details } },
    }));
    await navigateAutomationPage({ page, target: "asset_one" }, workspacePages, () => {});
    expect(details).toHaveBeenCalledWith("asset_one");
    expect(fetchJson).toHaveBeenCalledWith(
      page === "domains" ? "secrets/domains?view=asset" : "secrets/assets",
    );
    vi.mocked(router.navigate).mockClear();
    await expect(
      navigateAutomationPage({ page, target: "missing" }, workspacePages, () => {}),
    ).rejects.toThrow("AUTOMATION_OBJECT_DELETED");
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
