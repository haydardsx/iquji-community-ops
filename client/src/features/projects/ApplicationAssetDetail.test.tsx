import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Application } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationAssetDetail } from "./ApplicationAssetDetail";

vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

const timestamp = "2026-01-01T00:00:00Z";

const sampleApplication: Application = {
  id: "app_1",
  projectId: "proj_1",
  name: "web-portal",
  description: "门户服务",
  createdAt: timestamp,
  updatedAt: timestamp,
};

function renderWithClient(children: ReactNode, setup?: (client: QueryClient) => void) {
  const client = new QueryClient();
  setup?.(client);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">{children}</IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("应用资产引导定位", () => {
  it("应用定义保留独立资产目标和编辑控件", () => {
    const html = renderWithClient(
      <ApplicationAssetDetail
        application={sampleApplication}
        projectName="基础服务"
        onChanged={vi.fn()}
        onDeleted={vi.fn()}
      />,
      (client) => {
        client.setQueryData(["deployments", "asset", sampleApplication.id], {
          items: [],
        });
      },
    );

    expect(html).toContain('data-ops-guide-object="app_1"');
    expect(html).toContain('data-ops-guide-open="application.edit"');
  });
});
