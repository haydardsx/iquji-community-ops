import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import type { DataMaintenancePreview } from "./api";
import { DataMaintenanceDialog } from "./DataMaintenanceDialog";
import { MaintenanceImpact, MaintenanceNotice } from "./MaintenanceImpact";
import { MaintenancePhrase } from "./MaintenancePhrase";
import { maintenanceRequest } from "./maintenance-confirmation";

vi.mock("@iquji-community/web-component", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: ({
    title,
    headerActions,
    actions,
    children,
  }: {
    title: ReactNode;
    headerActions: ReactNode;
    actions: ReactNode;
    children: ReactNode;
  }) => (
    <div>
      <header>
        <h2>{title}</h2>
        {headerActions}
      </header>
      {children}
      <footer>{actions}</footer>
    </div>
  ),
}));

const clear: DataMaintenancePreview = {
  action: "clear_logs",
  confirmationToken: "preview-example",
  stateDigest: "state-example",
  confirmationPhrase: "清空日志",
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  deleteCounts: { operationLogs: 2, runtimeLogs: 0 },
  preserveCounts: { applications: 4, projects: 2, servers: 4 },
  blockers: [],
  warnings: [
    "仅清理本机控制面数据，不会卸载或删除远端 Docker、Swarm、Traefik、Jenkins、环境或应用资源。",
  ],
};

const reset: DataMaintenancePreview = {
  ...clear,
  action: "factory_reset",
  confirmationPhrase: "清空全部数据",
  deleteCounts: { applications: 4, servers: 4, projects: 1, metricSamples: 15 },
  preserveCounts: { projects: 1 },
};

describe("本地数据维护两步确认", () => {
  it.each([clear, reset])("首次打开 $action 时仅预检且不展示执行按钮与输入框", (preview) => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <DataMaintenanceDialog action={preview.action} onClose={vi.fn()} />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
    expect(html).toMatch(/<header>.*ops-maintenance-steps.*核对影响.*确认操作.*<\/header>/u);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("核对影响");
    expect(html).toContain("确认操作");
    expect(html).toContain("正在统计影响范围");
    expect(html).toMatch(/<footer>.*disabled.*下一步/u);
    expect(html).not.toContain("ops-maintenance-notice");
    expect(html).not.toMatch(/确认清空|确认重置|<input/u);
  });

  it.each([clear, reset])("$action 确认页把不可恢复后果与远端范围合为一条提示", (preview) => {
    const notice = <MaintenanceNotice action={preview.action} warnings={preview.warnings} />;
    const html = renderToStaticMarkup(notice);
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    expect(html.match(/<svg/g)).toHaveLength(1);
    expect(html).toMatch(/<p>[^<]*无法恢复[^<]*远端环境和应用不受影响。<\/p>/u);
    expect(html).not.toContain("仅清理本机控制面数据");
    const english = renderToStaticMarkup(notice, "en-US");
    expect(english).toContain("Remote environments and applications are unaffected.");
    expect(english).not.toContain("仅清理本机控制面数据");
  });

  it("确认时保留预检额外返回的告警且不重复显示", () => {
    const warning = "请先导出需要保留的记录。";
    const html = renderToStaticMarkup(
      <MaintenanceNotice action={clear.action} warnings={[...clear.warnings, warning, warning]} />,
    );
    expect(html.match(/请先导出需要保留的记录。/g)).toHaveLength(1);
    expect(html.match(/远端环境和应用不受影响。/g)).toHaveLength(1);
  });

  it("核对页只展示非零的删除和保留范围", () => {
    const html = renderToStaticMarkup(<MaintenanceImpact preview={clear} />);
    expect(html).not.toContain("ops-maintenance-notice");
    expect(html).toContain("本机历史操作审计日志");
    expect(html).not.toContain(">运行日志<");
    expect(html).toContain("3 项");
    expect(html).toContain("服务器");
    expect(html).not.toContain(clear.confirmationToken);
  });

  it("出厂重置标注默认项目，预检包含的监控数据也显示对应标签", () => {
    const html = renderToStaticMarkup(<MaintenanceImpact preview={reset} />);
    expect(html).toContain("4 类本地数据");
    expect(html).toContain("监控采样");
    expect(html).toContain("空的内置项目");
  });

  it("确认页校验原文，输入短语包含额外空白时不通过", () => {
    const render = (input: string) =>
      renderToStaticMarkup(
        <MaintenancePhrase
          phrase={reset.confirmationPhrase}
          input={input}
          disabled={false}
          onChange={vi.fn()}
        />,
      );
    expect(render("清空全部数据 ")).toContain("确认短语不匹配");
    expect(render("清空全部数据")).toContain('data-matched="true"');
    expect(render("")).toContain("复制确认短语");
  });

  it.each([clear, reset])("$action 必须经过预检并使用当前动作的有效凭证和精确短语", (preview) => {
    const { action, confirmationToken, stateDigest, confirmationPhrase } = preview;
    const request = (patch: Partial<DataMaintenancePreview>) =>
      maintenanceRequest(action, "confirm", { ...preview, ...patch }, confirmationPhrase);
    expect(maintenanceRequest(action, "review", preview, confirmationPhrase)).toBeNull();
    expect(maintenanceRequest(action, "confirm", null, confirmationPhrase)).toBeNull();
    expect(maintenanceRequest(action, "confirm", preview, `${confirmationPhrase} `)).toBeNull();
    expect(
      request({ action: action === "clear_logs" ? "factory_reset" : "clear_logs" }),
    ).toBeNull();
    expect(request({ blockers: ["DATA_MAINTENANCE_ACTIVE_TASK"] })).toBeNull();
    expect(request({ expiresAt: new Date(0).toISOString() })).toBeNull();
    expect(request({ confirmationToken: "" })).toBeNull();
    expect(request({ stateDigest: "" })).toBeNull();
    expect(request({})).toEqual({ confirmationToken, stateDigest, confirmationPhrase });
  });
});
