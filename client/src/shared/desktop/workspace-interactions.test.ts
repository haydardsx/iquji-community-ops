import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, it, vi } from "vitest";
import { reloadWorkspace } from "./workspace-interactions";

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

it.each([false, true])("桌面刷新把 ignoreCache=%s 交给 CEF 宿主", async (ignoreCache) => {
  const reload = vi.fn();
  const command = vi.fn();
  vi.stubGlobal("window", { location: { reload } });
  mockIPC(command);

  await reloadWorkspace(ignoreCache, false);

  expect(command).toHaveBeenCalledExactlyOnceWith("reload_webview", { ignoreCache });
  expect(reload).not.toHaveBeenCalled();
});
