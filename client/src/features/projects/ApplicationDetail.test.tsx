import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { Application, ProjectWorkspace } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationDetail } from "./ApplicationDetail";

vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/shared/operations/operation-tracker", () => ({ useOperationTracker: () => vi.fn() }));
const timestamp = "2026-01-01T00:00:00Z";
const application: Application = {
  id: "deployment_example",
  projectId: "project_example",
  name: "example-app",
  deploymentName: "线上",
  createdAt: timestamp,
  updatedAt: timestamp,
};
const config = {
  applicationId: application.id,
  sourceKind: "image" as const,
  runtimeKind: "docker" as const,
  sourceConfig: { provider: "image" as const, image: "example/app:1" },
  services: [{ slotKey: "svc-main", serviceName: "web", serverId: "server-one" }],
  containerConfig: { ports: [], volumes: [] },
};
const workspace: ProjectWorkspace = {
  project: { id: "project_example", name: "示例项目", createdAt: timestamp, updatedAt: timestamp },
  applications: [application],
  servers: [
    {
      id: "server-one",
      name: "服务器 A",
      publicHost: "server.example.test",
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ],
  applicationDeploymentConfigs: [config],
};
function render(
  tab: "source" | "config" | "logs" = "source",
  value = workspace,
  generations?: object,
) {
  const client = new QueryClient();
  if (generations) client.setQueryData(["application-generations", application.id], generations);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭">
          <ApplicationDetail
            application={application}
            onChanged={() => {}}
            onClose={() => {}}
            onDeleted={() => {}}
            onTabChange={() => {}}
            tab={tab}
            workspace={value}
          />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}
describe("部署工作区重构", () => {
  it("已配置部署始终显示方案、构建与三标签", () => {
    const html = render();
    expect(html).toContain("部署方案");
    expect(html).toContain("构建与发布");
    expect(html).toContain("来源配置");
    expect(html).toContain("部署配置");
    expect(html).toContain("运行与日志");
  });
  it("普通发布的版本信息收在浮层入口，五个操作与运行区始终位于标签前", () => {
    for (const tab of ["source", "config", "logs"] as const) {
      const page = render(tab, workspace, { current: { id: "current-one", phase: "active" } });
      const order = [
        'class="ops-deployment-overview"',
        'data-ops-guide-open="deployment.setup.edit"',
        'aria-label="发布记录"',
        'aria-label="版本与检查信息"',
        'aria-label="运行操作"',
        'data-ops-guide-action="application_release"',
        'class="ops-runtime-overview"',
        'class="ops-application-page__tabs"',
      ].map((marker) => page.indexOf(marker));
      expect(order.every((index, i) => index >= 0 && (!i || order[i - 1] < index))).toBe(true);
      expect(page).not.toContain("ops-runtime-generations");
      expect(page).not.toContain("current-one");
    }
  });
  it("首次配置只显示方案表单", () => {
    const html = render("source", {
      ...workspace,
      applicationDeploymentConfigs: [{ applicationId: application.id }],
    });
    expect(html).toContain("部署方案");
    expect(html).toContain("应用来源");
    expect(html).not.toContain("构建与发布");
    expect(html).not.toContain("实际运行状态");
    expect(html).not.toContain("部署配置");
  });
  it("部署配置显示服务配置与高级配置", () => {
    const html = render("config");
    expect(html).toContain("服务配置");
    expect(html).toContain("变量配置");
    expect(html).toContain("高级配置");
    expect(html).toContain("服务器 A");
    expect(html).toContain("web");
  });
  it("未发布时不虚构当前版本，窗口引导定位版本与检查信息", () => {
    const html = render("logs", workspace, {});
    expect(html).toContain('data-ops-guide-action="application_generations"');
    expect(html).toMatch(
      /<button[^>]*data-ops-guide-action="application_generations"[^>]*aria-label="版本与检查信息"/,
    );
    expect(html).not.toContain("当前版本");
    expect(html).not.toContain("ops-runtime-generations");
  });
  it("有保留版本时摘要提示清理，操作仅在运行状态中出现", () => {
    const data = {
      current: { id: "release-two", phase: "active" },
      previous: { id: "release-one", phase: "retained" },
    };
    const source = render("source", workspace, data);
    expect(source).toContain("确认并清理保留版本");
    expect(source).toContain("release-two");
    for (const tab of ["source", "config", "logs"] as const) {
      const page = render(tab, workspace, data);
      const status = 'data-ops-guide-action="application_generations"';
      expect(page.split(status)).toHaveLength(2);
      expect(page.indexOf("构建与发布")).toBeLessThan(page.indexOf(status));
      expect(page.indexOf(status)).toBeLessThan(page.indexOf("ops-application-page__tabs"));
      expect(page).toContain("ops-runtime-generations");
      expect(page.includes("ops-application-logs-panel")).toBe(tab === "logs");
    }
    const html = render("logs", workspace, data);
    expect(html).toContain("ops-runtime-generations");
    expect(html.indexOf('data-ops-guide-action="application_generations"')).toBeLessThan(
      html.indexOf("ops-runtime-generations"),
    );
    expect(html.indexOf("ops-runtime-generations")).toBeLessThan(
      html.indexOf("ops-application-logs-panel"),
    );
  });
});
