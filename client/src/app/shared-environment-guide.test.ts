import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import * as contextModule from "./action-guide-context";
import * as navigation from "./automation-navigation";
import { sharedEnvironmentGuide } from "./shared-environment-guide";

const click = vi.fn();
const anchor = (server: string) => ({
  getAttribute: () => server,
  getClientRects: () => [{}],
  closest: () => null,
  click,
});

beforeEach(() => {
  vi.spyOn(contextModule, "free").mockImplementation(() => {});
  vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  vi.spyOn(navigation, "awaitUI").mockImplementation(async (predicate) => {
    if (!predicate()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  });
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  click.mockReset();
});

describe("共享环境引导的目标边界", () => {
  const context = {
    a: { action: "server_shared_environment", target: "server-approved" },
    pages: workspacePages,
    owner: "client-approved",
  };
  it("只定位获准服务器的入口，不点击维护或启动操作", async () => {
    const control = anchor("server-approved");
    vi.spyOn(contextModule, "tagged").mockReturnValue(control as unknown as HTMLElement);
    const result = await sharedEnvironmentGuide(context);
    expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
      { page: "servers", tab: "runtime", target: "server-approved" },
      workspacePages,
      expect.any(Function),
    );
    expect(result.anchor).toBe(control);
    expect(click).not.toHaveBeenCalled();
  });
  it("拒绝把另一台服务器的同名入口当作引导目标", async () => {
    vi.spyOn(contextModule, "tagged").mockReturnValue(
      anchor("server-other") as unknown as HTMLElement,
    );
    await expect(sharedEnvironmentGuide(context)).rejects.toThrow("AUTOMATION_TARGET_UNAVAILABLE");
  });
});
