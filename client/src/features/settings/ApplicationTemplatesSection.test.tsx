import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { pluginQueryKey } from "@/features/plugins/api";
import { TemplatePluginBindings } from "@/features/templates/TemplatePluginBindings";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationTemplateDrawer } from "./ApplicationTemplateDrawer";
import { ApplicationTemplatesSection } from "./ApplicationTemplatesSection";
import { extractTemplateSummary, TemplateDetailDialog } from "./TemplateDetailDialog";

vi.mock("@/shared/ui/expandable-form-dialog", () => ({
  ExpandableFormDialog: ({
    open,
    title,
    description,
    children,
    actions,
    className,
    expandable,
    width,
  }: {
    open: boolean;
    title: ReactNode;
    description?: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
    className?: string;
    expandable?: boolean;
    width?: string;
  }) =>
    open ? (
      <div
        className={className}
        data-testid="expandable-form-dialog"
        data-expandable={String(Boolean(expandable))}
        data-dialog-width={width}
      >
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
      containerConfig: {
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
    const header = html.match(/<header\b[^>]*>(.*?)<\/header>/s)?.[1];
    expect(header).toContain("共 1 个模板");
    expect(header).toContain('aria-label="搜索模板"');
    expect(header).toContain("导入");
    expect(header).toContain("导出");
    expect(header).toContain("添加");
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
    expect(html.replace(/<[^>]*>/g, "")).toContain("data → /usr/share/nginx/html");
    expect(html).toContain('data-readonly="true"');
  });

  it("长模板标识、镜像摘要和依赖标识分别简写并提供复制，配置原文保持完整", () => {
    const image = `registry.example.org/mail@sha256:${"abcd1234".repeat(8)}`;
    const id = "demo-template-production-mail-frontend";
    const pluginId = "demo-plugin-production-mail-runtime";
    const name = "volume-production-mail-attachments";
    const target = "/srv/application/mail/attachments";
    const html = renderToStaticMarkup(
      <TemplateDetailDialog
        template={{
          ...sampleTemplate,
          id,
          config: {
            sourceConfig: { provider: "image", image },
            containerConfig: { volumes: [{ name, target }] },
          },
          plugins: [{ pluginId, version: "1.0.0", role: "runtime" }],
        }}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onInstall={vi.fn()}
      />,
    );
    const [summary, json] = html.split('<pre data-readonly="true">');
    for (const label of ["模板标识", "默认来源", "插件标识", "卷名称", "容器挂载目录"]) {
      expect(summary).toContain(`aria-label="复制${label}"`);
    }
    for (const value of [id, image, pluginId, name, target]) {
      expect(summary).toContain(`role="tooltip">${value}<`);
      expect(summary).not.toContain(`>${value}</code>`);
    }
    expect(json).toContain(image);
  });

  it("Git 地址和包版本的可复制值不含来源前缀", () => {
    const repositoryUrl = "https://example.org/demo/production-mail-service.git";
    expect(
      extractTemplateSummary({ sourceConfig: { provider: "git", repositoryUrl } }).source,
    ).toEqual({ prefix: "git", value: repositoryUrl });
    const sourceConfig = {
      provider: "npm",
      packageName: "@demo/production-mail-service",
      version: "1.2.3",
    };
    expect(extractTemplateSummary({ sourceConfig }).source).toEqual({
      prefix: "npm",
      value: "@demo/production-mail-service@1.2.3",
    });
  });

  it("安装模板的依赖缺失时分别简写插件与服务器标识", () => {
    const client = new QueryClient();
    client.setQueryData([...pluginQueryKey, "packages"], { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], { items: [] });
    const pluginId = "example-production-messaging-runtime";
    const serverId = "server_example_production_gateway";
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <TemplatePluginBindings
          template={{
            ...sampleTemplate,
            plugins: [{ pluginId, version: "1.0.0", role: "gateway" }],
          }}
          roles={{ gateway: serverId }}
          servers={[]}
          value={[]}
          onChange={vi.fn()}
          onValidity={vi.fn()}
        />
      </QueryClientProvider>,
    );
    for (const value of [pluginId, serverId]) {
      expect(html.split(value)).toHaveLength(2);
      expect(html).toContain(`role="tooltip">${value}<`);
    }
    expect(html).toContain('aria-label="复制插件标识"');
    expect(html).toContain('aria-label="复制服务器"');
  });

  it("新建和编辑模板保留弹窗，左侧纵排资料并在对应插件内分配角色", () => {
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
    expect(emptyHtml).toContain('class="ops-template-editor-dialog"');
    expect(emptyHtml).toContain('data-dialog-width="740px"');
    expect(emptyHtml).toContain('data-expandable="true"');
    expect(emptyHtml).toContain("新建应用模板");
    expect(emptyHtml).toContain("ops-template-plugins-grid");
    expect(emptyHtml).toContain("ops-template-plugin-tile");
    expect(emptyHtml).not.toContain("ops-template-plugin-roles");
    expect(emptyHtml).not.toContain("ops-form-hero");
    const leftPane = emptyHtml
      .split('class="ops-template-editor__left"')[1]
      ?.split("</section>")[0];
    expect(leftPane).toContain("ops-template-editor__fields");
    expect(leftPane).toContain('class="ops-template-editor__divider"');
    expect(leftPane).not.toContain("ops-form-grid");
    expect(emptyHtml).toContain("ops-template-editor__right");
    expect(emptyHtml.indexOf("ops-template-editor__fields")).toBeLessThan(
      emptyHtml.indexOf("ops-template-plugins-section"),
    );
    expect(emptyHtml.indexOf("ops-template-plugins-section")).toBeLessThan(
      emptyHtml.indexOf("ops-template-editor__right"),
    );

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
    expect(selectedHtml).toMatch(/class="iquji-input ops-template-editor__id"[^>]*disabled=""/);
    expect(selectedHtml).toContain("已锁定");
    const selectedStart = selectedHtml.indexOf('data-selected="true"');
    const selectedEnd = selectedHtml.indexOf('class="ops-template-plugin-tile"', selectedStart);
    const roleStart = selectedHtml.indexOf('class="ops-template-plugin-roles"', selectedStart);
    expect(roleStart).toBeGreaterThan(selectedStart);
    expect(roleStart).toBeLessThan(selectedEnd);
  });
});
