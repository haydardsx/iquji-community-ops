import type { ReactElement, ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { OperationHistoryButton } from "./operation-history";

const state = vi.hoisted(() => ({
  cursor: 0,
  values: [true, "failed", 3] as unknown[],
  setState: vi.fn(),
  query: vi.fn(),
  location: { search: {} as { operationId?: string } },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: () => [state.values[state.cursor++], state.setState],
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ state: { location: state.location }, subscribe: vi.fn(), navigate: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => {
    state.query(options);
    return { data: { items: [], pageSize: 20, total: 60 } };
  },
}));
vi.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en-US" }) }));

it.each([
  false,
  true,
])("仅图标=%s：精确日志打开时隐藏历史浮层，关闭后恢复原筛选和页码", (iconOnly) => {
  const scope = { serverId: "server-example", pluginId: "iquops-tinyslb" };
  const render = () => {
    state.cursor = 0;
    const view = OperationHistoryButton({ scope, iconOnly }) as ReactElement<{
      children: ReactNode[];
    }>;
    return view.props.children[1] as ReactElement<{ open: boolean }>;
  };
  expect(render().props.open).toBe(true);
  state.location.search = { operationId: "operation-example" };
  expect(render().props.open).toBe(false);
  state.location.search = {};
  expect(render().props.open).toBe(true);
  expect(state.setState).not.toHaveBeenCalled();
  for (const [options] of state.query.mock.calls) {
    expect(options.queryKey).toEqual(["operation-runs", "history", scope, 3, "failed"]);
  }
});
