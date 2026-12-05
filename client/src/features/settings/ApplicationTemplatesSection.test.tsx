import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { pluginQueryKey } from "@/features/plugins/api";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationTemplateDrawer } from "./ApplicationTemplateDrawer";
import { ApplicationTemplatesSection } from "./ApplicationTemplatesSection";
import { TemplateDetailDialog } from "./TemplateDetailDialog";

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

vi.mock("@iquji-community/web-editor/text", () => ({
  IqujiTextEditor: ({ value, readOnly }: { value: string; readOnly?: boolean }) => (
    <pre data-readonly={String(Boolean(readOnly))}>{value}</pre>
  ),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

describe("ApplicationTemplatesSection 应用模板页与弹窗", () => {
  const sampleTemplate = {
    id: "demo-web",
    name: "示例 Web 模板",
    description: "带默认端口与环境变量的示例应用模板",
    config: {
      sourceConfig: { provider: "image", image: "nginx:1.27-alpine" },
      swarmRuntime: {
        ports: [{ name: "http", protocol: "http", targetPort: 80 }],
        volumes: [{ name: "data", target: "/usr/share/nginx/html" }],
      },
      environmentVariables: [{ key: "PORT", valueSource: "plain_text", plainValue: "80" }],
    },
    plugins: [{ pluginId: "iquops-deploy", version: "1.0.0", role: "runtime" as const }],
  };

  it("目录页以响应式网格卡片展示模板，底部仅保留安装操作并将详情收进右上角菜单", () => {
    const client = new QueryClient();
    client.setQueryData(["application-templates"], { items: [sampleTemplate] });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ApplicationTemplatesSection />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("ops-templates-grid");
    expect(html).toContain("ops-template-card");
    expect(html).toContain("示例 Web 模板");
    expect(html).toContain("nginx:1.27-alpine");
    expect(html).toContain("ops-template-card__footer");
    expect(html).not.toContain("查看详情");
    expect(html).toContain('data-ops-guide-action="template.install"');
  });

  it("详情弹窗直观呈现摘要指标、依赖插件与只读配置 JSON", () => {
    const html = renderToStaticMarkup(
      <TemplateDetailDialog
        template={sampleTemplate}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onInstall={vi.fn()}
      />,
    );

    expect(html).toContain("模板详情 · 示例 Web 模板");
    expect(html).toContain("nginx:1.27-alpine");
    expect(html).toContain("http (HTTP 80)");
    expect(html).toContain("data → /usr/share/nginx/html");
    expect(html).toContain('data-readonly="true"');
  });

  it("新建/编辑模板使用可伸缩弹窗并以紧凑多列网格展示插件组合", () => {
    const client = new QueryClient();
    client.setQueryData([...pluginQueryKey, "packages"], {
      items: [
        {
          id: "pkg_deploy",
          builtin: true,
          digest: "sha256:deploy",
          manifest: {
            id: "iquops-deploy",
            name: "项目部署",
            version: "1.0.0",
            protocolVersion: 1,
            capabilities: [],
            permissions: [],
            dependencies: [],
            configSchema: {},
            actions: [],
            reversible: true,
          },
        },
        {
          id: "pkg_cert",
          builtin: true,
          digest: "sha256:cert",
          manifest: {
            id: "iquops-cert",
            name: "证书",
            version: "1.0.0",
            protocolVersion: 1,
            capabilities: [],
            permissions: [],
            dependencies: [],
            configSchema: {},
            actions: [],
            reversible: true,
          },
        },
      ],
      total: 2,
    });

    const emptyHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ApplicationTemplateDrawer
          open
          draft={{
            original: null,
            id: "my-service",
            name: "我的服务",
            description: "服务模板说明",
            config: JSON.stringify(sampleTemplate.config, null, 2),
            plugins: [],
          }}
          onClose={vi.fn()}
          onSave={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(emptyHtml).toContain('data-testid="expandable-form-dialog"');
    expect(emptyHtml).toContain("新建应用模板");
    expect(emptyHtml).toContain("ops-template-plugins-grid");
    expect(emptyHtml).toContain("ops-template-plugin-tile");
    expect(emptyHtml).not.toContain("ops-template-plugin-roles");
    expect(emptyHtml).not.toContain("ops-form-hero");

    const selectedHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ApplicationTemplateDrawer
          open
          draft={{
            original: "tpl-web",
            id: "tpl-web",
            name: "我的服务",
            description: "服务模板说明",
            config: JSON.stringify(sampleTemplate.config, null, 2),
            plugins: [{ pluginId: "iquops-deploy", version: "1.0.0", role: "runtime" }],
          }}
          onClose={vi.fn()}
          onSave={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(selectedHtml).toContain('data-selected="true"');
    expect(selectedHtml).toContain("ops-template-plugin-roles");
    expect(selectedHtml).toContain("ops-template-plugin-role-row");
    expect(selectedHtml).toContain("运行管理节点");
  });
});
