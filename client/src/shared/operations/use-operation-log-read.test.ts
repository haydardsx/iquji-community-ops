import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OperationRun } from "@/contracts/types";
import { useOperationLogRead } from "./use-operation-log-read";

const state = vi.hoisted(() => ({
  effects: [] as Array<() => unknown>,
  read: vi.fn(),
  frames: new Map<number, () => void>(),
  nextFrame: 1,
  mutation: (() => {}) as () => void,
  hidden: false,
  acknowledged: { current: new Set<string>() },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: () => state.acknowledged,
  useEffect: (effect: () => unknown) => {
    state.effects.push(effect);
  },
}));
vi.mock("@/shared/operations/activity", () => ({
  useOperationActivity: () => ({ markRead: state.read }),
}));
const run: OperationRun = {
  id: "run_example",
  action: "deploy_application",
  targetKind: "application",
  targetId: "deployment_example",
  status: "succeeded",
  updatedAt: "2026-01-01T00:01:00Z",
  createdAt: "2026-01-01T00:00:00Z",
};
const render = (current: OperationRun | undefined, displayed: boolean, revision = 1) => {
  state.effects = [];
  useOperationLogRead(current, displayed, revision, {
    current: {
      isConnected: true,
      closest: () => (state.hidden ? {} : null),
    } as unknown as HTMLElement,
  });
  for (const effect of state.effects) effect();
  flushFrames();
};
const flushFrames = () => {
  const pending = [...state.frames.values()];
  state.frames.clear();
  for (const frame of pending) frame();
};
beforeEach(() => {
  state.read.mockReset().mockResolvedValue(undefined);
  state.hidden = false;
  state.frames.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    const id = state.nextFrame++;
    state.frames.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => state.frames.delete(id));
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(callback: () => void) {
        state.mutation = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  state.acknowledged.current.clear();
  vi.stubGlobal("document", {
    visibilityState: "visible",
    body: {},
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("正文读取后的终态确认", () => {
  it("列表选择、读取失败、未加载正文和后台窗口不会确认已读", () => {
    render(run, false);
    render(undefined, true);
    render({ ...run, status: "running" }, true);
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    render(run, true);
    expect(state.read).not.toHaveBeenCalled();
  });
  it("实际展示终态正文只确认其版本，重新读取同版本去重，新版本需重新确认", () => {
    render(run, true);
    render(run, true, 2);
    expect(state.read).toHaveBeenCalledTimes(1);
    expect(state.read).toHaveBeenCalledWith(run.id, run.updatedAt, "succeeded");
    const changed = { ...run, status: "failed", updatedAt: "2026-01-01T00:02:00Z" };
    render(changed, false, 3);
    expect(state.read).toHaveBeenCalledTimes(1);
    render(changed, true, 4);
    expect(state.read).toHaveBeenLastCalledWith(run.id, changed.updatedAt, "failed");
  });
  it("被上层抽屉以 aria-hidden 或 inert 隐藏的正文不确认，恢复前景后再确认", () => {
    state.hidden = true;
    render(run, true);
    expect(state.read).not.toHaveBeenCalled();
    state.hidden = false;
    state.mutation();
    flushFrames();
    expect(state.read).toHaveBeenCalledWith(run.id, run.updatedAt, run.status);
  });
  it("确认失败后保留未读，用户重新读取正文可以重试", async () => {
    state.read.mockRejectedValueOnce(Error("OFFLINE"));
    render(run, true);
    await Promise.resolve();
    expect(state.acknowledged.current.size).toBe(0);
    render(run, true, 2);
    expect(state.read).toHaveBeenCalledTimes(2);
  });
});
