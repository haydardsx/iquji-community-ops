import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import { fetchJson } from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import * as navigation from "./automation-navigation";
import { tunnelCreateGuide } from "./tunnel-guide";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));
vi.mock("@/shared/desktop/workspace-interactions", () => ({ workspaceHasDrafts: () => false }));
vi.mock("@/shared/tutorial/controller", () => ({ tutorialActive: () => false }));

const submit = vi.fn();
const field = {
  getClientRects: () => [{}],
  closest: () => null,
  getAttribute: (name: string) => (name === "data-ops-guide-field" ? "serverId" : null),
};
const formElement = {
  ...field,
  getAttribute: (name: string) => (name === "data-ops-guide-form" ? "tunnel.create" : null),
  querySelectorAll: () => [field],
};
const options = {
  a: { action: "tunnel_create", target: "srv_example" },
  pages: workspacePages,
  owner: "client",
};
let selected = "";
beforeEach(() => {
  vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
    if (!predicate()) throw Error("NOT_READY");
  });
  vi.spyOn(navigation, "visibleDialog").mockReturnValue(false);
  selected = "";
  vi.mocked(fetchJson).mockResolvedValue({ items: [{ id: "srv_example" }] });
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
  vi.stubGlobal("document", {
    querySelectorAll: (selector: string) =>
      selector === "[data-ops-guide-form]"
        ? [formElement]
        : selector === "[data-ops-guide-field]"
          ? [field]
          : [],
  });
  liveControls.scopes.set("tunnels", () => ({ target: "", tab: "", facts: { ready: true } }));
  liveControls.openers.set("tunnel.create", () => {
    liveControls.forms.set("tunnel.create", () => ({
      target: `tunnel.create/${selected}`,
      values: { serverId: selected },
      fields: {
        serverId: (value: string) => {
          selected = value;
        },
      },
      close: vi.fn(),
      submit,
    }));
  });
});
afterEach(() => {
  liveControls.scopes.clear();
  liveControls.forms.clear();
  liveControls.openers.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("隧道创建引导", () => {
  it.each([
    "tunnel_create",
    "tunnel_preview",
  ])("%s 只定位获准服务器，不预检或提交", async (action) => {
    await tunnelCreateGuide({ ...options, a: { ...options.a, action } });
    expect(selected).toBe("srv_example");
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledWith("servers");
    expect(submit).not.toHaveBeenCalled();
  });
  it("拒绝不匹配的目标响应并保持表单关闭", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ items: [{ id: "srv_other" }] });
    await expect(tunnelCreateGuide(options)).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
    expect(liveControls.forms.size).toBe(0);
  });
  it("不覆盖用户已有表单", async () => {
    liveControls.openers.get("tunnel.create")?.();
    await expect(tunnelCreateGuide(options)).rejects.toThrow("AUTOMATION_DRAFT_ACTIVE");
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
