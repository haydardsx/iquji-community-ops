import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import {
  bindGuideForm,
  closeActionGuide,
  noteGuideFormOpen,
} from "@/shared/tutorial/action-guide-state";
import { guideAction } from "./action-guide";
import * as navigation from "./automation-navigation";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));
const invoke = (action: string, target: string, field = "", owner = "client") =>
  guideAction({ action, target, field }, workspacePages, owner, "Example client");

const input = vi.fn();
const save = vi.fn();
const cancel = vi.fn();
const fakeNode = (attrs: Record<string, string> = {}) => ({
  getClientRects: () => [{}],
  closest: () => null,
  getAttribute: (name: string) => attrs[name],
  hasAttribute: (name: string) => Object.hasOwn(attrs, name),
  scrollIntoView: vi.fn(),
  querySelectorAll: (selector: string) => nodes[selector] || [],
});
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

describe("部署方案引导", () => {
  it("仅定位指定部署的方案卡，不能切换方案或选定服务器", async () => {
    vi.mocked(fetchJson).mockResolvedValue({
      id: "dep_one",
      projectId: "project_one",
      applicationId: "app_one",
    });
    const card = (id: string) =>
      fakeNode({ "data-ops-guide-form": "deployment.setup", "data-ops-guide-deployment": id });
    nodes["[data-ops-guide-form]"] = [card("dep_two")];
    await expect(invoke("deployment_setup", "dep_one")).rejects.toThrow(
      "AUTOMATION_TARGET_UNAVAILABLE",
    );
    nodes["[data-ops-guide-form]"] = [card("dep_one")];
    await expect(invoke("deployment_setup", "dep_one")).resolves.toMatchObject({
      located: true,
      executed: false,
    });
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      expect.objectContaining({
        plugin: "iquops-deploy",
        target: "project_one",
        application: "app_one",
        deployment: "dep_one",
      }),
      workspacePages,
      expect.any(Function),
    );
    expect(vi.mocked(fetchJson).mock.calls).toEqual([
      ["deployments/dep_one"],
      ["deployments/dep_one"],
    ]);
  });
});

describe("模板操作引导", () => {
  it("模板引导的表单只能由用户打开后交给同一客户端继续定位", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ id: "asset_one" });
    let value = "";
    liveControls.scopes.set("application-templates", () => ({
      target: "",
      tab: "",
      facts: { ready: true },
      controls: {
        target: {
          value,
          run: (id) => {
            value = id;
          },
        },
      },
    }));
    nodes["[data-ops-guide-action]"] = [
      fakeNode({
        "data-ops-guide-action": "template.install",
        "data-ops-guide-object": "template_one",
      }),
    ];
    await guideAction(
      { action: "template_install", target: "asset_one", template: "template_one" },
      workspacePages,
      "client",
      "Example client",
    );
    const read = () => ({
      target: "template.install/asset_one",
      values: { name: "example" },
      fields: { name: input },
      close: cancel,
      submit: save,
    });
    noteGuideFormOpen("template.install/asset_one");
    liveControls.forms.set("template.install", read);
    bindGuideForm("template.install", read, read().target);
    nodes["[data-ops-guide-form]"] = [fakeNode({ "data-ops-guide-form": "template.install" })];
    expect(await invoke("form_fill", read().target, "name")).toMatchObject({
      located: true,
      executed: false,
    });
    expect(input).not.toHaveBeenCalled();
    closeActionGuide();
    await expect(invoke("form_submit", read().target, "", "other")).rejects.toThrow(
      "AUTOMATION_DRAFT_ACTIVE",
    );
    expect(save).not.toHaveBeenCalled();
  });
});
