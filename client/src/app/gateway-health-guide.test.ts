import { expect, it, vi } from "vitest";
import { fetchJson } from "@/shared/api/client";
import { guideHandlers } from "./action-guide";
import * as navigation from "./automation-navigation";

vi.mock("@/shared/api/client", () => ({ fetchJson: vi.fn() }));
it("路由诊断弹窗移除后，健康探测的仅引导请求明确返回入口不可用", async () => {
  const navigate = vi.spyOn(navigation, "navigateAutomationPage").mockResolvedValue(undefined);
  await expect(guideHandlers.gateway_health()).rejects.toThrow("AUTOMATION_OBJECT_UNAVAILABLE");
  expect(navigate).not.toHaveBeenCalled();
  expect(fetchJson).not.toHaveBeenCalled();
  navigate.mockRestore();
});
