import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { workspacePages } from "@/contracts/pages";
import * as api from "@/shared/api/client";
import { liveControls } from "@/shared/desktop/automation-controls";
import * as contextModule from "./action-guide-context";
import * as navigation from "./automation-navigation";
import { certificateAccountGuide } from "./certificate-account-guide";

const click = vi.fn();
const node = () =>
  ({ getClientRects: () => [{}], closest: () => null, click }) as unknown as HTMLElement;
const panel = node();
const control = node();
const input = {
  a: { action: "certificate_account_save", target: "account-one" },
  pages: workspacePages,
  owner: "client",
};

beforeEach(() => {
  vi.spyOn(contextModule, "free").mockImplementation(() => {});
  vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  vi.spyOn(navigation, "awaitUI").mockImplementation(async (ready) => {
    if (!ready()) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
  });
  vi.spyOn(api, "fetchJson").mockResolvedValue({ items: [{ id: "account-one" }] });
  vi.spyOn(contextModule, "tagged").mockImplementation((attribute, key, root) => {
    if (attribute === "data-ops-guide-account-panel" && key === "account-one") return panel;
    if (attribute === "data-ops-guide-action" && root === panel) return control;
    if (attribute === "data-ops-guide-open" && key === "certificate.account.create") return control;
    return undefined;
  });
  liveControls.scopes.set("certificate-accounts", () => ({
    target: "certificates",
    tab: "accounts",
    facts: { ready: true },
  }));
  liveControls.scopes.set("certificate-account", () => ({
    target: "account-one",
    tab: "accounts",
    facts: { ready: true },
  }));
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
});
afterEach(() => {
  liveControls.scopes.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  click.mockReset();
});

it("精确定位账户详情操作，不执行编辑、删除或提交", async () => {
  for (const action of ["certificate_account_save", "certificate_account_delete"]) {
    expect((await certificateAccountGuide({ ...input, a: { ...input.a, action } })).anchor).toBe(
      control,
    );
  }
  expect(navigation.navigateAutomationPage).toHaveBeenCalledWith(
    { page: "plugins", plugin: "iquops-cert", tab: "accounts", target: "account-one" },
    workspacePages,
    expect.any(Function),
  );
  expect(click).not.toHaveBeenCalled();
  expect(vi.mocked(api.fetchJson).mock.calls.every((args) => args.length === 1)).toBe(true);
});

it("新建仅定位新增按钮，不会误用当前已选账户", async () => {
  expect(
    (
      await certificateAccountGuide({
        ...input,
        a: { action: "certificate_account_save", target: "certificates" },
      })
    ).anchor,
  ).toBe(control);
  expect(api.fetchJson).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});

it("账户不存在或页面切换到另一个账户时拒绝定位", async () => {
  vi.mocked(api.fetchJson).mockResolvedValueOnce({ items: [] });
  await expect(certificateAccountGuide(input)).rejects.toThrow("AUTOMATION_OBJECT_DELETED");
  expect(navigation.navigateAutomationPage).not.toHaveBeenCalled();
  liveControls.scopes.set("certificate-account", () => ({
    target: "account-other",
    tab: "accounts",
    facts: { ready: true },
  }));
  await expect(certificateAccountGuide(input)).rejects.toThrow("AUTOMATION_TARGET_UNAVAILABLE");
  expect(click).not.toHaveBeenCalled();
});
