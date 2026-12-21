import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOperationLogRead } from "@/shared/operations/use-operation-log-read";
import { renderToStaticMarkup } from "@/test/render";
import { OperationLogViewerPanel } from "./operation-log-viewer-panel";

vi.mock("@/shared/operations/use-operation-log-read", () => ({ useOperationLogRead: vi.fn() }));
vi.mock("@/shared/ui/use-operation-feedback", () => ({ useOperationError: vi.fn() }));
vi.mock("@iquji-community/web-component/log-viewer", () => ({ IqujiLogViewer: () => null }));
vi.mock("@iquji-community/web-component/patterns", () => ({ IqujiConfirmDialog: () => null }));
vi.mock("@iquji-community/web-component", () => ({
  IqujiButton: () => null,
  IqujiBadge: () => null,
}));
const run = {
  id: "run_example",
  action: "deploy_application",
  status: "succeeded",
  targetKind: "application",
  targetId: "deployment_example",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:01:00Z",
};
beforeEach(() => vi.clearAllMocks());

describe("日志展示与已读确认边界", () => {
  it.each([
    { active: true, logs: true, body: true, confirm: true },
    { active: false, logs: true, body: true, confirm: false },
    { active: true, logs: false, body: false, confirm: false },
    { active: true, logs: true, body: false, confirm: false },
  ])("正文可见性与实际数据决定确认 $confirm", ({ active, logs, body, confirm }) => {
    const client = new QueryClient();
    client.setQueryData(["operation-run", run.id], run);
    if (logs)
      client.setQueryData(["operation-logs", run.id, run.updatedAt, run.status], {
        pages: [
          {
            items: body
              ? [
                  {
                    id: "line",
                    operationRunId: run.id,
                    timestamp: run.updatedAt,
                    source: "worker",
                    phase: "finish",
                    level: "info",
                    event: "operation.completed",
                    message: "completed",
                  },
                ]
              : [],
            page: 1,
            pageSize: 100,
            total: body ? 1 : 0,
          },
        ],
        pageParams: [1],
      });
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <OperationLogViewerPanel operationId={run.id} active={active} />
      </QueryClientProvider>,
    );
    expect(useOperationLogRead).toHaveBeenCalledWith(
      run,
      confirm,
      expect.any(Number),
      expect.objectContaining({ current: null }),
    );
  });
  it("上一终态的缓存正文不能清除新终态未读", () => {
    const client = new QueryClient();
    client.setQueryData(["operation-run", run.id], {
      ...run,
      updatedAt: "2026-01-01T00:02:00Z",
      status: "failed",
    });
    client.setQueryData(["operation-logs", run.id, run.updatedAt, run.status], {
      pages: [
        {
          items: [{ id: "old", operationRunId: run.id, timestamp: run.updatedAt, message: "old" }],
          page: 1,
          pageSize: 100,
          total: 1,
        },
      ],
      pageParams: [1],
    });
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <OperationLogViewerPanel operationId={run.id} active />
      </QueryClientProvider>,
    );
    expect(vi.mocked(useOperationLogRead).mock.lastCall?.[1]).toBe(false);
  });
});
