import type { KeyboardEvent, MouseEvent, ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OperationActivityDot, type OperationActivityItem } from "./activity";

const state = vi.hoisted(() => ({
  items: [] as OperationActivityItem[],
  navigate: vi.fn(),
  markRead: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useContext: () => ({ items: state.items, markRead: state.markRead }),
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ navigate: state.navigate }) }));
vi.mock("@/shared/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const item: OperationActivityItem = {
  id: "run_certificate",
  action: "invoke_plugin_action",
  status: "failed",
  targetKind: "server",
  targetId: "server_example",
  active: false,
  unread: true,
  readVersion: "failed:version",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:01:00Z",
  scope: {
    pluginId: "iquops-cert",
    certificateId: "certificate_example",
    serverIds: ["server_example"],
    reachable: true,
  },
};
type Link = ReactElement<{
  onClick: (event: MouseEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}>;
beforeEach(() => {
  state.items = [item];
  vi.clearAllMocks();
});

describe("活动圆点交互", () => {
  it("点击圆点打开精确日志，阻止父资源选择并且不确认已读", () => {
    const dot = OperationActivityDot({
      scope: { pluginId: "iquops-cert" },
      interactive: true,
    }) as Link;
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    dot.props.onClick(event as unknown as MouseEvent);
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(state.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        operationId: item.id,
        serverId: "server_example",
        pluginId: "iquops-cert",
        tab: "certificates",
        certificateId: "certificate_example",
      },
    });
    expect(state.markRead).not.toHaveBeenCalled();
  });
  it.each(["Enter", " "])("键盘%s定位同一操作，不触发父控件", (key) => {
    const dot = OperationActivityDot({
      scope: { certificateId: "certificate_example" },
      interactive: true,
    }) as Link;
    const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    dot.props.onKeyDown(event as unknown as KeyboardEvent);
    expect(state.navigate).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(state.markRead).not.toHaveBeenCalled();
  });
  it("非当前范围、已读或不可达结果不产生可点击入口", () => {
    expect(OperationActivityDot({ scope: { certificateId: "other_certificate" } })).toBeNull();
    state.items = [{ ...item, scope: { ...item.scope, reachable: false } }];
    expect(OperationActivityDot({})).toBeNull();
    state.items = [{ ...item, unread: false }];
    expect(OperationActivityDot({})).toBeNull();
    expect(state.navigate).not.toHaveBeenCalled();
    expect(state.markRead).not.toHaveBeenCalled();
  });
  it("按钮内默认仅展示状态，不增加嵌套交互控件", () => {
    const dot = OperationActivityDot({ scope: { pluginId: "iquops-cert" } }) as Link;
    expect(dot.type).not.toBe("a");
    expect(dot.props.onClick).toBeUndefined();
    expect(dot.props.onKeyDown).toBeUndefined();
  });
  it("成功未读入口明确说明日志未查看，并指向原操作", () => {
    state.items = [{ ...item, status: "succeeded", readVersion: "succeeded:version" }];
    const link = OperationActivityDot({
      scope: { pluginId: "iquops-cert" },
      interactive: true,
    }) as ReactElement<{ title: string; href: string }>;
    expect(link.props.title).toContain("activity.succeededUnread");
    expect(link.props.title).not.toContain("activity.failedUnread");
    expect(link.props.href).toContain(`operationId=${item.id}`);
  });
  it("插件入口聚合多个插件，实例入口只保留可到达的基础设施日志", () => {
    const migration = {
      ...item,
      id: "run_migration",
      scope: {
        pluginId: "iquops-health",
        instanceId: "monitor_example",
        targetKind: "server",
        serverIds: ["server_example"],
        reachable: true,
      },
    };
    state.items = [item, migration];
    const parent = OperationActivityDot({
      scopes: [{ pluginId: "iquops-cert" }, { pluginId: "iquops-health" }],
    });
    expect(parent).not.toBeNull();
    expect(
      OperationActivityDot({ scope: { pluginId: "iquops-cert" }, infrastructure: true }),
    ).toBeNull();
    const infrastructure = OperationActivityDot({
      scope: { pluginId: "iquops-health" },
      infrastructure: true,
      interactive: true,
    }) as Link;
    infrastructure.props.onClick({
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as MouseEvent);
    expect(state.navigate).toHaveBeenCalledWith({
      to: "/plugins",
      search: {
        operationId: migration.id,
        pluginId: "iquops-health",
        tab: "monitoring",
        instanceId: "monitor_example",
      },
    });
    expect(state.markRead).not.toHaveBeenCalled();
    state.items = [{ ...migration, unread: false }];
    expect(OperationActivityDot({ scopes: [{ pluginId: "iquops-health" }] })).toBeNull();
  });
});
