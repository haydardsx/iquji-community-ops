import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { TerminalDrawer } from "./terminal-drawer";

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDrawer: ({ children }: { children: ReactNode }) => children,
}));

it("容器终端的副本标识可分别复制，连接按钮独立且保留完整目标", () => {
  const nodeId = "node_0123456789abcdef01234567";
  const id = "task_0123456789abcdef01234567";
  const serviceName = "example-service-production-west";
  const html = renderToStaticMarkup(
    <TerminalDrawer
      id="app_example"
      name="示例服务"
      open
      kind="application"
      onOpenChange={vi.fn()}
      runtime={{
        availability: "available",
        status: "running",
        checkedAt: "2026-01-01T00:00:00Z",
        services: [
          {
            serviceSlotKey: "web",
            serviceId: "svc_example",
            serviceName,
            serverId: "server_example",
            expectedReplicas: 2,
            desiredReplicas: 2,
            runningReplicas: 2,
            tasks: [
              { id, nodeId, status: "running" },
              { id: "second", nodeId, status: "running" },
              { id: "other", nodeId, status: "stopped" },
            ],
          },
        ],
      }}
    />,
  );
  for (const value of [id, nodeId, serviceName]) {
    expect(html).toContain(`role="tooltip">${value}<`);
    expect(html).not.toContain(`>${value}</code>`);
  }
  expect(html).toContain(`aria-label="容器终端 · ${serviceName} · ${id}"`);
  expect(html.match(/aria-label="复制任务 ID"/g)).toHaveLength(2);
  expect(html).not.toContain("other");
  expect(html).not.toMatch(/<button\b(?:(?!<\/button>)[\s\S])*<button\b/);
});
