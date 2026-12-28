import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contract from "@/contracts/automation";
import { workspacePages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import {
  fillAutomationField,
  formState,
  liveControls,
  submitAutomationForm,
} from "@/shared/desktop/automation-controls";
import {
  bindGuideForm,
  closeActionGuide,
  noteGuideFormOpen,
} from "@/shared/tutorial/action-guide-state";

import { guideAction, guideHandlers, locateDeploymentGuide } from "./action-guide";
import * as navigation from "./automation-navigation";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));

const invoke = (action: string, target: string, field = "", owner = "client") =>
  guideAction({ action, target, field }, workspacePages, owner, "Example client");
const input = vi.fn(),
  save = vi.fn(),
  cancel = vi.fn(),
  open = vi.fn();
const fakeNode = (attrs: Record<string, string> = {}) => ({
  getClientRects: () => [{}],
  closest: () => null,
  getAttribute: (name: string) => attrs[name],
  hasAttribute: (name: string) => Object.hasOwn(attrs, name),
  scrollIntoView: vi.fn(),
  querySelectorAll: (selector: string) => nodes[selector] || [],
});
const deploymentPanel = (id: string, action = "server_deployments") =>
  fakeNode({ "data-ops-guide-server": id, "data-ops-guide-action": action });
let nodes: Record<string, ReturnType<typeof fakeNode>[]>;
beforeEach(() => {
  vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
    if (!predicate()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  });
  vi.spyOn(navigation, "visibleDialog").mockReturnValue(false);
  vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  nodes = Object.fromEntries(
    Object.entries({
      "data-ops-guide-open": "project.create",
      "data-ops-guide-command": "submit",
      "data-ops-guide-form": "project.create",
      "data-ops-guide-field": "name",
      "data-ops-guide-control": "home.refresh",
      "data-ops-action-card": "",
    }).map(([attr, value]) => [`[${attr}]`, [fakeNode({ [attr]: value })]]),
  );
  vi.stubGlobal("document", { querySelectorAll: (selector: string) => nodes[selector] || [] });
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
  vi.stubGlobal("window", { location: { href: "http://localhost/", pathname: "/" } });
  liveControls.openers.set("project.create", open);
  liveControls.scopes.set("projects", () => ({ target: "", tab: "" }));
  liveControls.scopes.set("home", () => ({
    target: "",
    tab: "",
    controls: { refresh: { run: input } },
  }));
});
afterEach(() => {
  closeActionGuide();
  liveControls.openers.clear();
  liveControls.forms.clear();
  liveControls.scopes.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});
describe("操作引导", () => {
  it.each([
    "deployment_services_set",
    "deployment_runtime_set",
  ])("%s 仅定位获准部署的配置，不触发编辑", async (action) => {
    vi.mocked(fetchJson).mockResolvedValue({
      id: "one",
      projectId: "project",
      applicationId: "app",
    });
    vi.spyOn(navigation, "revealDeploymentPanel").mockResolvedValue(
      fakeNode() as unknown as HTMLElement,
    );
    nodes["[data-deployment-panel]"] = [
      fakeNode({
        "data-deployment-panel": "deployment.services",
        "data-ops-guide-deployment": "one",
      }),
    ];
    await expect(invoke(action, "one")).resolves.toMatchObject({ located: true, executed: false });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      expect.objectContaining({ deployment: "one", section: "config" }),
      workspacePages,
      expect.any(Function),
    );
    if (action === "deployment_runtime_set")
      expect(navigation.revealDeploymentPanel).toHaveBeenCalledWith("one", "runtime");
    expect(open).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it("域名关联编辑与 DNS 核验分别定位详情弹窗中的对应操作", async () => {
    const edit = fakeNode({ "data-ops-guide-domain-edit": "domain-one" });
    nodes["[data-ops-guide-domain-edit]"] = [edit];
    expect(await invoke("domain_servers_set", "domain-one")).toMatchObject({
      located: true,
      executed: false,
      hint: "page",
    });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      { page: "domains", target: "domain-one" },
      workspacePages,
      expect.any(Function),
    );
    const check = fakeNode({ "data-ops-guide-domain-check": "domain-one" });
    nodes["[data-ops-guide-domain-check]"] = [check];
    expect(await invoke("domain_dns_check", "domain-one")).toMatchObject({
      located: true,
      executed: false,
      hint: "page",
    });
    expect(edit.getAttribute("data-ops-guide-domain-edit")).toBe("domain-one");
    expect(check.getAttribute("data-ops-guide-domain-check")).toBe("domain-one");
  });
  it("旧 FRPS 服务导航只定位服务器与实例抽屉，不调用安装控件", async () => {
    nodes["[data-ops-guide-action]"] = [
      fakeNode({ "data-ops-guide-action": "plugin.install-list" }),
    ];
    expect(
      await guideAction(
        {
          action: "page_open",
          page: "plugins",
          plugin: "iquops-frps",
          tab: "frps",
          target: "server_one",
          instance: "frps_one",
        },
        workspacePages,
        "client",
        "Example client",
      ),
    ).toMatchObject({ located: true, executed: false, hint: "page" });
    expect(open).not.toHaveBeenCalled();
    expect(fetchJson).not.toHaveBeenCalled();
  });
  it.each([
    "application.published-ports",
  ])("%s 仅在明确选中部署记录的部署配置工作区定位，不猜测或改换页面", async (target) => {
    liveControls.openers.set(target, open);
    nodes["[data-ops-guide-open]"] = [fakeNode({ "data-ops-guide-open": target })];
    await expect(invoke("form_open", target)).rejects.toThrow("AUTOMATION_OBJECT_REQUIRED");
    liveControls.scopes.set("application-detail", () => ({
      target: "application_one",
      tab: "config",
    }));
    liveControls.scopes.set("plugins", () => ({
      target: "iquops-deploy",
      tab: "deployments",
      facts: { pluginId: "iquops-deploy", section: "config" },
    }));
    await expect(invoke("form_open", target)).rejects.toThrow("AUTOMATION_OBJECT_REQUIRED");
    liveControls.scopes.set("plugins", () => ({
      target: "application_one",
      tab: "deployments",
      facts: { pluginId: "iquops-deploy", section: "config" },
    }));
    expect(await invoke("form_open", target)).toMatchObject({
      located: true,
      executed: false,
      hint: "open",
    });
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
  it("证书引导只定位指定实例、证书和动作，不触发签发", async () => {
    vi.mocked(fetchJson).mockResolvedValue({
      items: [{ id: "owner_one", pluginId: "iquops-cert", serverId: "server_one" }],
    });
    liveControls.scopes.set("certificate-workspace", () => ({
      target: "owner_one",
      tab: "certificates",
      facts: {
        ready: true,
        available: true,
        instanceId: "owner_one",
        certificateId: "certificate_one",
      },
    }));
    nodes["[data-ops-guide-action]"] = [
      fakeNode({
        "data-ops-guide-action": "plugin.iquops-cert.request",
        "data-ops-guide-instance": "owner_one",
        "data-ops-guide-certificate": "certificate_one",
      }),
    ];
    const args = {
      action: "plugin_invoke",
      target: "server_one",
      instance: "owner_one",
      pluginAction: "request",
      arguments: JSON.stringify({ certificateId: "certificate_one" }),
    };
    expect(await guideAction(args, workspacePages, "client", "Example client")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      {
        page: "plugins",
        plugin: "iquops-cert",
        tab: "certificates",
        target: "server_one",
        instance: "owner_one",
        certificate: "certificate_one",
      },
      workspacePages,
      expect.any(Function),
    );
    expect(fetchJson).toHaveBeenCalledTimes(1);
    nodes["[data-ops-guide-action]"] = [
      fakeNode({
        "data-ops-guide-action": "plugin.iquops-cert.request",
        "data-ops-guide-instance": "other_owner",
        "data-ops-guide-certificate": "certificate_one",
      }),
    ];
    await expect(guideAction(args, workspacePages, "client", "Example client")).rejects.toThrow(
      "AUTOMATION_TARGET_UNAVAILABLE",
    );
  });
  it("正式合同中每个可引导动作都有真实处理器", () => {
    expect(Object.keys(guideHandlers).sort()).toEqual(
      contract.commands
        .filter((item) => item.guide)
        .map((item) => item.name)
        .sort(),
    );
  });
  it("只定位已注册的控件，控件未挂载时明确失败", async () => {
    expect(await invoke("page_control", "home", "refresh")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(input).not.toHaveBeenCalled();
    delete nodes["[data-ops-guide-control]"];
    await expect(invoke("page_control", "home", "refresh")).rejects.toThrow(
      "AUTOMATION_TARGET_UNAVAILABLE",
    );
    await expect(invoke("page_control", "home", "unknown")).rejects.toThrow(
      "AUTOMATION_FIELD_UNAVAILABLE",
    );
  });
  it("项目侧栏引导只打开指定服务器的部署清单并定位扫描操作", async () => {
    const show = vi.fn(() => {
      nodes["[data-ops-guide-server]"] = [
        deploymentPanel("server-two"),
        deploymentPanel("server-two", "server_deployments_refresh"),
      ];
    });
    liveControls.openers.set("server.deployments/server-two", show);
    const result = await invoke("server_deployments_refresh", "server-two");
    expect(result).toMatchObject({ located: true, executed: false });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      { page: "plugins", plugin: "iquops-deploy", tab: "deployments" },
      workspacePages,
      expect.any(Function),
    );
    expect(fetchJson).not.toHaveBeenCalled();
    await expect(invoke("server_deployments_refresh", "other")).rejects.toThrow(
      "AUTOMATION_TARGET_UNAVAILABLE",
    );
    expect(show).toHaveBeenCalledOnce();
  });
  it("登记引导只定位所选服务器的候选应用，用户也可以自行选择", async () => {
    const list = deploymentPanel("server-two");
    const other = deploymentPanel("server-one");
    const first = fakeNode({ "data-ops-guide-application": "app-first" });
    const second = fakeNode({ "data-ops-guide-application": "app-second" });
    nodes["[data-ops-guide-server]"] = [other, list];
    list.querySelectorAll = () => [first, second];
    const base = { action: "server_deployment_adopt", target: "server-two" };
    expect((await locateDeploymentGuide(base)).anchor).toBe(list);
    expect((await locateDeploymentGuide({ ...base, application: "app-second" })).anchor).toBe(
      second,
    );
    other.querySelectorAll = () => [fakeNode({ "data-ops-guide-application": "missing" })];
    await expect(locateDeploymentGuide({ ...base, application: "missing" })).rejects.toThrow(
      "AUTOMATION_TARGET_UNAVAILABLE",
    );
    expect(save).not.toHaveBeenCalled();
  });
  it("来源配置仅引导到所选部署的原位编辑按钮，定位不打开编辑会话", async () => {
    const target = "application.source";
    liveControls.scopes.set("application-detail", () => ({ target: "deploy_one", tab: "source" }));
    liveControls.scopes.set("plugins", () => ({
      target: "deploy_one",
      tab: "deployments",
      facts: { pluginId: "iquops-deploy" },
    }));
    liveControls.openers.set(target, open);
    nodes["[data-ops-guide-open]"] = [fakeNode({ "data-ops-guide-open": target })];
    expect(await invoke("form_open", target)).toMatchObject({
      located: true,
      executed: false,
      hint: "open",
    });
    expect(open).not.toHaveBeenCalled();
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
  });
  it("用户主动打开后才能继续指引该表单，多客户端和重新打开的草稿彼此隔离", async () => {
    const form = () => ({
      target: "project.create",
      values: { name: "example" },
      fields: { name: input },
      close: cancel,
      submit: save,
    });
    nodes["[data-ops-guide-open]"] = [];
    nodes["[data-ops-guide-menu]"] = [fakeNode({ "data-ops-guide-menu": "project.create" })];
    expect(await invoke("form_open", "project.create")).toMatchObject({
      located: true,
      executed: false,
      hint: "createProjectMenu",
    });
    expect(open).not.toHaveBeenCalled();
    await expect(invoke("form_open", "project.create", "", "other")).rejects.toThrow(
      "AUTOMATION_TUTORIAL_OWNED",
    );
    noteGuideFormOpen("project.create");
    liveControls.forms.set("project.create", form);
    bindGuideForm("project.create", form);
    const response = await invoke("form_fill", "project.create", "name");
    expect(response).toMatchObject({ located: true, executed: false });
    expect(response).not.toHaveProperty("values");
    await invoke("form_submit", "project.create");
    expect([input.mock.calls, save.mock.calls, cancel.mock.calls]).toEqual([[], [], []]);
    closeActionGuide();
    await expect(invoke("form_fill", "project.create", "name", "other")).rejects.toThrow(
      "AUTOMATION_DRAFT_ACTIVE",
    );
    liveControls.forms.set("project.create", () => form());
    await expect(invoke("form_fill", "project.create", "name")).rejects.toThrow(
      "AUTOMATION_DRAFT_ACTIVE",
    );
  });
  it("按服务器实例引导人工专填字段，状态只公开字段名和授权范围内的表单值", async () => {
    const id = "server.jenkins.bind",
      target = `${id}/server-sample`;
    const read = () => ({
      target,
      values: { domainId: "domain-sample" },
      fields: { domainId: input },
      manualFields: ["viewerPassword"],
      close: cancel,
      submit: save,
    });
    liveControls.forms.set(id, read);
    nodes["[data-ops-guide-form]"] = [fakeNode({ "data-ops-guide-form": id })];
    nodes["[data-ops-guide-field]"] = [fakeNode({ "data-ops-guide-field": "viewerPassword" })];
    const editing = { client: "sample", target, read };
    expect(
      await guideAction(
        { action: "form_fill", target, field: "viewerPassword" },
        workspacePages,
        "sample",
        "Client",
        editing,
      ),
    ).toMatchObject({ located: true, executed: false, hint: "manualPassword" });
    expect(formState(target).forms[0]).toEqual({
      id,
      target,
      fields: ["domainId"],
      manualFields: ["viewerPassword"],
      values: { domainId: "domain-sample" },
    });
    expect(formState().forms[0].values).toBeUndefined();
    closeActionGuide();
    await expect(
      guideAction(
        { action: "form_fill", target: `${id}/other`, field: "viewerPassword" },
        workspacePages,
        "sample",
        "Client",
        editing,
      ),
    ).rejects.toThrow("AUTOMATION_DRAFT_ACTIVE");
  });
  it("Jenkins 表单只接受登记字段，提交失败和无效回执均可观察，成功只返回操作 ID 和状态", async () => {
    const submit = vi.fn();
    const form = {
      target: "server.jenkins.bind/server-sample",
      values: {},
      fields: { domainId: input },
      manualFields: ["viewerPassword"],
      operationReceipt: true,
      close: cancel,
      submit,
    };
    expect(() => fillAutomationField(form, "viewerPassword", "example")).toThrow(
      "AUTOMATION_MANUAL_INPUT_REQUIRED",
    );
    expect(() => fillAutomationField(form, "gatewayServerId", "other-server")).toThrow(
      "AUTOMATION_FIELD_UNAVAILABLE",
    );
    expect(input).not.toHaveBeenCalled();
    fillAutomationField(form, "domainId", "domain-sample");
    expect(input).toHaveBeenCalledWith("domain-sample");
    submit
      .mockRejectedValueOnce(Error("AUTOMATION_MANUAL_INPUT_REQUIRED"))
      .mockRejectedValueOnce(Error("EXAMPLE_FAILED"))
      .mockResolvedValueOnce({ status: "queued" })
      .mockResolvedValueOnce({ id: "run-sample", status: "queued", internal: "example" });
    await expect(submitAutomationForm(form)).rejects.toThrow("AUTOMATION_MANUAL_INPUT_REQUIRED");
    await expect(submitAutomationForm(form)).rejects.toThrow("EXAMPLE_FAILED");
    await expect(submitAutomationForm(form)).rejects.toThrow("AUTOMATION_OPERATION_UNVERIFIED");
    await expect(submitAutomationForm(form)).resolves.toEqual({
      operationRunId: "run-sample",
      status: "queued",
    });
  });
  it.each([
    "template_install",
    "template_install_preview",
  ])("%s 只定位指定模板并绑定应用资产，不创建部署或打开表单", async (action) => {
    vi.mocked(fetchJson).mockResolvedValue({ id: "asset_one" });
    let selected = "";
    const target = vi.fn((id: string) => {
      selected = id;
    });
    const install = vi.fn();
    liveControls.scopes.set("application-templates", () => ({
      target: "",
      tab: "",
      facts: { ready: true },
      controls: { target: { value: selected, run: target }, install: { run: install } },
    }));
    nodes["[data-ops-guide-action]"] = [
      fakeNode({
        "data-ops-guide-action": "template.install",
        "data-ops-guide-object": "template_one",
      }),
    ];
    const args = { action, target: "asset_one", template: "template_one" };
    expect(await guideAction(args, workspacePages, "client", "Example client")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(fetchJson).toHaveBeenCalledWith("projects/applications/asset_one");
    expect(target).toHaveBeenCalledWith("asset_one");
    expect(install).not.toHaveBeenCalled();
    expect(liveControls.forms.size).toBe(0);
    await expect(
      guideAction(
        { ...args, template: "template_missing" },
        workspacePages,
        "client",
        "Example client",
      ),
    ).rejects.toThrow("AUTOMATION_TARGET_UNAVAILABLE");
    vi.mocked(fetchJson).mockResolvedValue({ id: "asset_other" });
    await expect(guideAction(args, workspacePages, "client", "Example client")).rejects.toThrow(
      "AUTOMATION_OBJECT_UNAVAILABLE",
    );
    expect(vi.mocked(fetchJson).mock.calls.every((call) => call.length === 1)).toBe(true);
  });
  it("发布引导使用精确部署身份，不选择同一应用的其他环境", async () => {
    vi.mocked(fetchJson).mockResolvedValue({
      id: "deployment_one",
      applicationId: "asset_one",
      projectId: "project_one",
    });
    nodes["[data-ops-guide-action]"] = [
      fakeNode({ "data-ops-guide-action": "application_release" }),
    ];
    expect(await invoke("application_release", "deployment_one")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      {
        page: "plugins",
        plugin: "iquops-deploy",
        target: "project_one",
        application: "asset_one",
        deployment: "deployment_one",
        tab: "deployments",
        section: "source",
      },
      workspacePages,
      expect.any(Function),
    );
    expect(fetchJson).toHaveBeenCalledWith("deployments/deployment_one");
    expect(save).not.toHaveBeenCalled();
  });
  it.each([
    undefined,
    "failed_one",
  ])("插件安装引导只定位获准服务器及实例 %s，不打开安装确认", async (instance) => {
    vi.mocked(fetchJson).mockImplementation(async (path) => ({
      items:
        path === "platform/plugins"
          ? [{ id: "pkg_one", manifest: { id: "iquops-frps" } }]
          : [
              {
                id: "failed_one",
                pluginId: "iquops-frps",
                serverId: "server_one",
                packageId: "pkg_one",
                canRetryInstall: true,
              },
            ],
    }));
    let selected = "";
    const selectPackage = vi.fn((id: string) => {
      selected = id;
    });
    const install = vi.fn();
    liveControls.scopes.set("plugin-install", () => ({
      target: "iquops-frps",
      tab: "install",
      facts: { ready: true },
      controls: { package: { value: selected, run: selectPackage }, server: { run: install } },
    }));
    const button = fakeNode({ "data-ops-guide-action": "plugin.install" });
    const server = fakeNode({ "data-ops-guide-object": "server_one" });
    const failed = fakeNode({ "data-ops-guide-object": "failed_one" });
    const panel = fakeNode({ "data-ops-guide-action": "plugin.install-list" });
    panel.querySelectorAll = () => [server];
    server.querySelectorAll = () => (instance ? [failed] : [button]);
    failed.querySelectorAll = () => [button];
    nodes["[data-ops-guide-action]"] = [panel];
    const args = {
      action: "plugin_install",
      target: "server_one",
      package: "pkg_one",
      ...(instance ? { instance } : {}),
    };
    expect(await guideAction(args, workspacePages, "client", "Example client")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      expect.objectContaining({
        page: "plugins",
        plugin: "iquops-frps",
        target: "server_one",
        tab: "tunnels",
      }),
      workspacePages,
      expect.any(Function),
    );
    expect(selectPackage).toHaveBeenCalledWith("pkg_one");
    expect(install).not.toHaveBeenCalled();
    await expect(
      guideAction({ ...args, target: "server_other" }, workspacePages, "client", "Example client"),
    ).rejects.toThrow(instance ? "AUTOMATION_OBJECT_UNAVAILABLE" : "AUTOMATION_TARGET_UNAVAILABLE");
    expect(save).not.toHaveBeenCalled();
  });
  it.each([
    { serverId: "other_server" },
    { pluginId: "other_plugin" },
    { packageId: "other_package" },
    { canRetryInstall: false },
  ])("安装重试引导拒绝身份或安装状态变化 %j", async (change) => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce({ items: [{ id: "pkg_one", manifest: { id: "iquops-frps" } }] })
      .mockResolvedValueOnce({
        items: [
          {
            id: "failed_one",
            pluginId: "iquops-frps",
            serverId: "server_one",
            packageId: "pkg_one",
            canRetryInstall: true,
            ...change,
          },
        ],
      });
    await expect(
      guideAction(
        {
          action: "plugin_install",
          target: "server_one",
          package: "pkg_one",
          instance: "failed_one",
        },
        workspacePages,
        "client",
        "Example client",
      ),
    ).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
