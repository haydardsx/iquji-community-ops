import { beforeEach, expect, it, vi } from "vitest";
import { usePluginDetailBusy } from "./use-plugin-detail-busy";

const state = vi.hoisted(() => ({
  ref: { current: undefined as ((busy: boolean) => void) | undefined },
  effects: [] as Array<{ dependencies: unknown[]; cleanup?: () => void }>,
  cursor: 0,
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: (value: (busy: boolean) => void) => {
    state.ref.current ??= value;
    return state.ref;
  },
  useEffect: (effect: () => undefined | (() => void), dependencies: unknown[]) => {
    const index = state.cursor++;
    const previous = state.effects[index];
    if (
      !previous ||
      dependencies.some((value, key) => !Object.is(previous.dependencies[key], value))
    ) {
      previous?.cleanup?.();
      state.effects[index] = { dependencies, cleanup: effect() || undefined };
    }
  },
}));
const render = (busy: boolean, callback: (busy: boolean) => void) => {
  state.cursor = 0;
  usePluginDetailBusy(busy, callback);
};
beforeEach(() => {
  state.effects = [];
  state.ref.current = undefined;
});
it("父级回调重建不重复上报，只有忙碌变化和卸载释放状态", () => {
  const first = vi.fn();
  const next = vi.fn();
  render(true, first);
  render(true, next);
  render(true, next);
  expect(first).toHaveBeenCalledExactlyOnceWith(true);
  expect(next).not.toHaveBeenCalled();
  render(false, next);
  expect(next).toHaveBeenCalledExactlyOnceWith(false);
  render(true, next);
  for (const effect of state.effects) effect.cleanup?.();
  expect(next.mock.calls).toEqual([[false], [true], [false]]);
});
