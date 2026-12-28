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
              configuredServices={[
                { slotKey: "main", serviceName: "example-service", serverId: "server" },
              ]}
              dirty={false}
              loading={loading}
              error={undefined}
              runtime={runtime}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

  it("初次读取未返回时不把已配置服务误报为未部署", () => {
    const html = renderState(undefined, true);
    expect(html).toContain('aria-label="正在检查远端服务"');
    expect(html).not.toContain("未部署");
    expect(html).not.toContain("example-service");
  });

  it("后台刷新保留已读取的服务和运行状态", () => {
    const html = renderState(baseRuntime, true);
    expect(html).toContain(baseRuntime.services[0].serviceName);
    expect(html).toContain("运行中");
    expect(html).not.toContain("未部署");
  });

  it("运行服务卡只保留服务操作入口，不添加网关配置入口", () => {
    const runtime: ApplicationRuntime = {
      ...baseRuntime,
      services: [
        {
          ...baseRuntime.services[0],
          serviceSlotKey: "web",
          ports: [
            {
              name: "http",
              protocol: "http",
              containerPort: 80,
              publishedHost: "192.0.2.11",
              publishedPort: 8081,
              publishedVerified: true,
            },
          ],
        },
        {
          ...baseRuntime.services[0],
          serviceSlotKey: "internal",
          serviceName: "internal",
          ports: [{ name: "tcp", protocol: "tcp", containerPort: 5432 }],
        },
      ],
    };
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              applicationId="application_1"
              configuredServices={[
                { slotKey: "web", serviceName: "web", serverId: "server_1" },
                { slotKey: "internal", serviceName: "internal", serverId: "server_1" },
              ]}
              dirty={false}
              loading={false}
              error={undefined}
              runtime={runtime}
              onChanged={vi.fn()}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
    expect(html).not.toContain('aria-label="配置网关入口"');
    expect(html.match(/aria-label="服务操作"/g)).toHaveLength(2);
    const cardStart = html.indexOf(`aria-label="${runtime.services[0].serviceName}"`);
    const statusIndex = html.indexOf("运行中", cardStart);
    const actionIndex = html.indexOf('aria-label="服务操作"', cardStart);
    expect(statusIndex).toBeGreaterThan(cardStart);
    expect(actionIndex).toBeGreaterThan(statusIndex);
    expect(html).toContain('aria-label="internal"');
  });

  it("运行卡片复制服务与缺少名称的服务器标识，保留完整提示", () => {
    const serverId = "server_0123456789abcdef0123456789abcdef";
    const service = { ...baseRuntime.services[0], serverId };
    const html = renderState({ ...baseRuntime, services: [service] }, false);
    for (const value of [serverId, service.serviceName]) {
      expect(html).toContain(`role="tooltip">${value}</span>`);
      expect(html).not.toContain(`>${value}</code>`);
    }
    expect(html).toContain('aria-label="复制服务器"');
    expect(html).toContain('aria-label="复制服务名称"');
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

  it("服务卡显示状态和副本，多个端口换行并保留协议与发布状态", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              dirty={false}
              loading={false}
              error={undefined}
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

    expect(html).toContain("ops-runtime-services");
    expect(html).toContain("ops-deployment-status");
    expect(html).toContain(">1/1<");
    expect(html).not.toContain("<table");
    expect(html).toContain("lol 服务器");
    expect(html).toContain("ops-runtime-ports-wrap");
    expect(html).toContain("submission · TCP 587");
    expect(html).toContain("submission · 587");
    expect(html).toContain("submission · TCP 587 · 未发布");
    expect(html).not.toContain("ops-runtime-task-pill");
    expect(html).not.toContain("卸载运行服务前，请先在访问入口中停用已生效的规则。");
  });

  it("指定槽位先显示，未绑定的服务及额外运行服务仍可见", () => {
    const html = renderToStaticMarkup(
      <ApplicationRuntimeSection
        selectedServiceSlotKey="extra"
        configuredServices={[
          { slotKey: "unbound", serviceName: "worker", serverId: "" },
          { slotKey: "main", serviceName: "portal", serverId: "server_1" },
        ]}
        dirty={false}
        loading={false}
        error={undefined}
        runtime={{
          ...baseRuntime,
          services: [
            ...baseRuntime.services,
            {
              ...baseRuntime.services[0],
              serviceSlotKey: "extra",
              serviceName: "extra-web",
              ports: [{ name: "web", protocol: "http", containerPort: 80, publishedPort: 8081 }],
            },
          ],
        }}
      />,
    );
    expect(html.match(/<article/g)).toHaveLength(3);
    expect(html).toContain('aria-label="extra-web" data-ops-selected-service="true"');
    expect(html.indexOf("extra-web")).toBeLessThan(html.indexOf("worker"));
    expect(html).toContain("未指定节点");
    expect(html).toContain("web · 80");
    expect(html).toContain("web · HTTP 80 · 公开端口 8081");
  });

  it("存在失败任务与错误信息时显式渲染任务异常标签", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationRuntimeSection
              dirty={false}
              loading={false}
              error={undefined}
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
