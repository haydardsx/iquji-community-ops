import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationRuntime } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationRuntimeActions } from "./ApplicationRuntimeActions";

type MenuItem = {
  key: string;
  kind?: string;
  label?: string;
  disabled?: boolean;
  onSelect?: () => void;
};
const menu = vi.hoisted(() => ({ items: [] as MenuItem[] }));

vi.mock("@iquji-community/web-component", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@iquji-community/web-component")>()),
  IqujiDropdownMenu: ({ items, trigger }: { items: MenuItem[]; trigger: ReactNode }) => {
    menu.items = items;
    return trigger;
  },
}));

vi.mock("@iquji-community/web-component/patterns", () => ({
  IqujiConfirmDialog: () => null,
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, reset: vi.fn() }),
}));

describe("ApplicationRuntimeActions 服务终端入口", () => {
  const runtime: ApplicationRuntime = {
    availability: "available",
    checkedAt: "2026-12-27T00:00:00Z",
    status: "running",
    services: [
      {
        serviceSlotKey: "web",
        serviceId: "service_web",
        serviceName: "示例前端",
        serverId: "server_web",
        expectedReplicas: 1,
        desiredReplicas: 1,
        runningReplicas: 1,
        ports: [],
        tasks: [{ id: "task_web", nodeId: "node_web", status: "running" }],
      },
    ],
  };

  beforeEach(() => {
    menu.items = [];
  });

  it("批量菜单保留运行操作，终端只出现在对应服务菜单", () => {
    const onTerminal = vi.fn();
    const renderMenu = (service = false) =>
      renderToStaticMarkup(
        <ApplicationRuntimeActions
          applicationId="deployment_example"
          runtime={runtime}
          dirty={false}
          onChanged={vi.fn()}
          serviceSlotKey={service ? "web" : undefined}
          onTerminal={service ? onTerminal : undefined}
        />,
      );
    renderMenu();
    expect(menu.items.map((item) => item.key)).toEqual([
      "stop",
      "restart",
      "separator",
      "uninstall",
    ]);
    renderMenu(true);
    const terminal = menu.items.find((item) => item.key === "terminal");
    expect(terminal).toMatchObject({ label: "容器终端", disabled: false });
    terminal?.onSelect?.();
    expect(onTerminal).toHaveBeenCalledOnce();
  });

  it("所选服务没有运行中的任务时禁用终端入口", () => {
    renderToStaticMarkup(
      <ApplicationRuntimeActions
        applicationId="deployment_example"
        runtime={{
          ...runtime,
          services: [{ ...runtime.services[0], tasks: [] }],
        }}
        dirty={false}
        onChanged={vi.fn()}
        serviceSlotKey="web"
        onTerminal={vi.fn()}
      />,
    );
    expect(menu.items.find((item) => item.key === "terminal")?.disabled).toBe(true);
  });
});
