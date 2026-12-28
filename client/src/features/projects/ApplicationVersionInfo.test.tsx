import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationRuntime } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationVersionInfo } from "./ApplicationVersionInfo";

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiPopover: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const service = {
  serviceSlotKey: "web",
  serviceId: "service_web",
  serviceName: "web",
  serverId: "server_one",
  expectedReplicas: 2,
  desiredReplicas: 2,
  runningReplicas: 2,
  tasks: [],
};
const runtime: ApplicationRuntime = {
  availability: "available",
  status: "running",
  checkedAt: "2026-01-01T10:00:00Z",
  services: [
    service,
    {
      ...service,
      serviceSlotKey: "jobs",
      serviceId: "service_jobs",
      serviceName: "jobs",
      runningReplicas: 0,
    },
  ],
};

describe("部署版本浮层", () => {
  it("提供完整版本号、复制和检查时间，按运行中的服务计数", () => {
    const current = "gen_example_release_20260101_010203";
    const html = renderToStaticMarkup(
      <ApplicationVersionInfo
        current={current}
        runtime={runtime}
        loading={false}
        failed={false}
        guide
        onDetails={vi.fn()}
      />,
    );
    expect(html).toContain(current);
    expect(html).toContain('aria-label="复制当前版本"');
    expect(html).toContain(runtime.checkedAt);
    expect(html).toContain("1 个服务运行中");
    expect(html).toContain("查看详情");
  });

  it("未发布时隐藏版本行，检查失败时不将缓存报告为实时数据", () => {
    const html = renderToStaticMarkup(
      <ApplicationVersionInfo runtime={runtime} loading={false} failed guide onDetails={vi.fn()} />,
    );
    expect(html).not.toContain("当前版本");
    expect(html).toContain("运行状态暂不可用");
    expect(html).not.toContain("个服务运行中");
  });
});
