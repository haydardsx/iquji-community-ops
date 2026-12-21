import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { MonitoringProjectsGroupView } from "./MonitoringProjectsGroupView";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));

describe("MonitoringProjectsGroupView 应用运行状态展示", () => {
  it("应用运行时显示共享成功状态圆点与文字", () => {
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭通知">
            <MonitoringProjectsGroupView
              isLoading={false}
              onlyAbnormal={false}
              searchKeyword=""
              items={[
                {
                  projectId: "proj_1",
                  projectName: "测试项目",
                  applicationId: "app_1",
                  applicationName: "测试应用",
                  status: "success",
                  runningContainers: 1,
                  alerts: [],
                },
              ]}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(markup).toContain('data-tone="success" data-variant="dot"');
    expect(markup).toContain("运行中");
    expect(markup).not.toContain('data-tone="neutral"');
  });
});
