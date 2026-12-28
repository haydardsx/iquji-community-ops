import { IqujiNotificationProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { ServerDialog } from "./ServerDialog";

vi.mock("@/shared/ui/expandable-form-dialog", () => ({
  ExpandableFormDialog: ({
    open,
    title,
    description,
    children,
    actions,
  }: {
    open: boolean;
    title: ReactNode;
    description?: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
  }) =>
    open ? (
      <div data-testid="expandable-form-dialog">
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
        {children}
        <div>{actions}</div>
      </div>
    ) : null,
}));

describe("ServerDialog 添加/编辑服务器弹窗", () => {
  it("去掉冗余描述文字并采用紧凑双分组与全本地化标签", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiNotificationProvider closeLabel="关闭">
          <ServerDialog open server={null} onOpenChange={vi.fn()} onSaved={vi.fn()} />
        </IqujiNotificationProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("添加服务器");
    expect(html).toContain("ops-dialog-columns");
    const groups = html.match(/<section class="ops-form-section">.*?<\/section>/gu);
    expect(groups).toHaveLength(2);
    for (const group of groups ?? []) {
      expect(group).toMatch(/ops-form-section__title.*ops-form-grid/u);
    }
    expect(html).toContain("连接参数");
    expect(html).toContain("系统信息");
    expect(html).toContain("系统架构");
    expect(html).toContain("包管理器");
    expect(html).toContain("服务管理器");
    expect(html).not.toContain("Docker");
    expect(html).not.toContain("录入主机连接参数以支持容器编排与远程运维。");
    expect(html).not.toContain(">Package Manager<");
    expect(html).not.toContain(">Service Manager<");
    expect(html).not.toContain(">Docker Registry Mirror URL<");
  });
});
