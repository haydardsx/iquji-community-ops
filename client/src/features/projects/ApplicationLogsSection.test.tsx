import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationLogsSection } from "./ApplicationLogsSection";

describe("ApplicationLogsSection 运行日志面板", () => {
  it("运行日志保留来源切换、单页数量选择与分页控制条", () => {
    const client = new QueryClient();
    const mockItems = Array.from({ length: 65 }, (_, i) => ({
      id: `log-${i}`,
      timestamp: "2026-01-01T12:00:00Z",
      source: "docker",
      serviceSlotKey: "main",
      message: `log line content ${i}`,
    }));

    client.setQueryData(["application-service-logs", "app-1", "main"], {
      availability: "available",
      items: mockItems,
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ApplicationLogsSection
          applicationId="app-1"
          services={[{ serviceName: "主服务", slotKey: "main", serverId: "server" }]}
        />
      </QueryClientProvider>,
    );

    expect(html).toContain("容器运行日志");
    expect(html).toContain("应用运行日志");
    const header = html.split("ops-section-panel__body")[0];
    expect(header).toContain("ops-application-logs__actions");
    expect(header).toContain('data-ops-guide-action="log_slot"');
    expect(header.indexOf("log_slot")).toBeLessThan(header.indexOf("容器运行日志"));
    expect(header).toContain("应用运行日志");
    expect(html).not.toContain("ops-application-logs__subbar");
    expect(html).toContain("log line content 49");
    expect(html).not.toContain("log line content 50");
    expect(html).toContain("ops-application-logs__viewer-wrapper");
    expect(html).toContain("ops-application-logs__page-size");
    expect(html).toContain("ops-application-logs__pagination-bar");
    expect(html).toContain("第 1 - 50 行，共 65 行");
    expect(html).toContain("上一页");
    expect(html).toContain("下一页");
    expect(html).toContain("1");
    expect(html).toContain("2");
  });

  it("按选中服务读取日志，保留原始消息和可筛选的级别", () => {
    const client = new QueryClient();
    client.setQueryData(["application-service-logs", "app-1", "worker"], {
      availability: "available",
      items: ["INFO 服务就绪", "WARN 队列积压", "ERROR 任务超时"].map((message, id) => ({
        id: String(id),
        source: "docker",
        serviceSlotKey: "worker",
        message,
      })),
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ApplicationLogsSection
          applicationId="app-1"
          services={[
            { serviceName: "主服务", slotKey: "main", serverId: "server" },
            { serviceName: "任务服务", slotKey: "worker", serverId: "server" },
          ]}
          selectedServiceSlotKey="worker"
        />
      </QueryClientProvider>,
    );

    expect(html).toContain("docker 任务服务");
    for (const level of ["info", "warn", "error"]) {
      expect(html).toContain(`data-level="${level}"`);
    }
    expect(html).toContain("ERROR 任务超时");
    expect(html).toContain("共 3 条日志");
    for (const action of ["搜索日志", "展开", "复制", "刷新", "滚动到底部"]) {
      expect(html).toContain(action);
    }
  });

  it("日志首次加载尚未返回数据时渲染加载状态容器与提示文案", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ApplicationLogsSection
          applicationId="app-1"
          services={[{ serviceName: "主服务", slotKey: "main", serverId: "server" }]}
        />
      </QueryClientProvider>,
    );

    expect(html).toContain("ops-application-logs__loading");
    expect(html).toContain("正在读取运行日志…");
    expect(html).not.toContain("ops-application-logs__viewer-wrapper");
  });
});
