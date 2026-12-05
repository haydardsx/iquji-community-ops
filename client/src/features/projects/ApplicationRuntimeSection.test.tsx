import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationRuntime } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationRuntimeSection } from "./ApplicationRuntimeSection";

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({
    isPending: false,
    submit: vi.fn(),
    cancelPending: vi.fn(),
    reset: vi.fn(),
  }),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

describe("ApplicationRuntimeSection 实际运行状态", () => {
  const baseRuntime: ApplicationRuntime = {
    availability: "available",
    status: "running",
    checkedAt: "2026-12-04T03:34:25Z",
    services: [
      {
        serviceSlotKey: "main",
        serviceId: "svc_1",
        serviceName: "app-0f42e0aa1f9d7d7c00000000d603",
        serverId: "server_1",
        expectedReplicas: 1,
        desiredReplicas: 1,
        runningReplicas: 1,
        ports: [
          { name: "imaps", protocol: "tcp", containerPort: 993 },
          { name: "pop3s", protocol: "tcp", containerPort: 995 },
          { name: "smtp", protocol: "tcp", containerPort: 25 },
          { name: "smtps", protocol: "tcp", containerPort: 465 },
          { name: "submission", protocol: "tcp", containerPort: 587 },
        ],
        tasks: [{ id: "task_1", nodeId: "node_1", status: "running" }],
      },
    ],
  };

  const renderState = (runtime: ApplicationRuntime | undefined, loading: boolean) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              applicationId="app_1"
              configuredServices={[{ slotKey: "main", serviceName: "example-service" }]}
              dirty={false}
              hasActiveRoutes={false}
              loading={loading}
              error={undefined}
              onChanged={vi.fn()}
              runtime={runtime}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

  it("初次读取未返回时不把已配置服务误报为未部署", () => {
    const html = renderState(undefined, true);
    expect(html).toContain('aria-label="正在检查远端 Swarm 服务"');
    expect(html).not.toContain("未部署");
    expect(html).not.toContain("example-service");
  });

  it("后台刷新保留已读取的服务和运行状态", () => {
    const html = renderState(baseRuntime, true);
    expect(html).toContain(baseRuntime.services[0].serviceName);
    expect(html).toContain("运行中");
    expect(html).not.toContain("未部署");
  });

  it("远端无法读取时区分未知与明确未部署", () => {
    const unavailable = renderState(
      { ...baseRuntime, availability: "unavailable", services: [] },
      false,
    );
    expect(unavailable).toContain("无法读取");
    expect(unavailable).not.toContain("未部署");
    const missing = renderState(
      { ...baseRuntime, availability: "not_deployed", services: [] },
      false,
    );
    expect(missing).toContain("未部署");
  });

  it("合并状态与副本列、省略健康冗余任务点并使用可换行端口容器，且不平铺静态规则提示", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              applicationId="app_1"
              dirty={false}
              hasActiveRoutes
              loading={false}
              error={undefined}
              onChanged={vi.fn()}
              runtime={baseRuntime}
              servers={[
                {
                  id: "server_1",
                  name: "lol 服务器",
                  publicHost: "192.0.2.10",
                  port: 22,
                  sshUser: "root",
                  status: "healthy",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-01T00:00:00Z",
                },
              ]}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("ops-runtime-table");
    expect(html).toContain("状态与副本");
    expect(html).toContain("lol 服务器");
    expect(html).toContain("ops-runtime-ports-wrap");
    expect(html).toContain("submission · TCP 587");
    expect(html).toContain("ops-field-help-trigger");
    expect(html).toContain("ops-section-inline-meta");
    expect(html).not.toContain("ops-runtime-task-pill");
    expect(html).not.toContain("卸载运行服务前，请先在访问入口中停用已生效的规则。");
  });

  it("存在失败任务与错误信息时显式渲染任务异常标签", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              applicationId="app_1"
              dirty={false}
              hasActiveRoutes={false}
              loading={false}
              error={undefined}
              onChanged={vi.fn()}
              runtime={{
                ...baseRuntime,
                status: "degraded",
                services: [
                  {
                    ...baseRuntime.services[0],
                    runningReplicas: 0,
                    tasks: [
                      {
                        id: "task_err",
                        nodeId: "node_1",
                        status: "failed",
                        error: "exit 1",
                      },
                    ],
                  },
                ],
              }}
              servers={[]}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("ops-runtime-task-pill");
    expect(html).toContain("exit 1");
  });
});
