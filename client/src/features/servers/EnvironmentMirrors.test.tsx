import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SharedEnvironmentResource } from "@/contracts/shared-environment";
import type { Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { EnvironmentMirrors, EnvironmentMirrorsEditor } from "./EnvironmentMirrors";
import { SharedEnvironmentResourceDetail } from "./SharedEnvironmentResourceDetail";

vi.mock("@iquji-community/web-component", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@iquji-community/web-component")>();
  return {
    ...actual,
    IqujiDialog: ({
      open,
      title,
      headerActions,
      children,
      actions,
    }: {
      open: boolean;
      title?: ReactNode;
      headerActions?: ReactNode;
      children?: ReactNode;
      actions?: ReactNode;
    }) =>
      open ? (
        <section data-testid="environment-dialog">
          <h2>{title}</h2>
          {headerActions}
          {children}
          <footer>{actions}</footer>
        </section>
      ) : null,
  };
});

vi.mock("@/features/servers/SharedEnvironmentMaintenance", () => ({
  SharedEnvironmentMaintenance: () => null,
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));

const timestamp = "2026-01-02T03:04:05Z";
const sampleServer: Server = {
  id: "srv_example",
  name: "演示服务器",
  publicHost: "192.0.2.10",
  port: 22,
  sshUser: "root",
  createdAt: timestamp,
  updatedAt: timestamp,
  platformProfile: {
    dockerRepoMirror: "aliyun",
    dockerRegistryMirrorUrl: "https://registry.example.com",
  },
};

const sampleResource: SharedEnvironmentResource = {
  id: "res_docker",
  capability: "container.runtime",
  name: "Docker Engine",
  manager: "host",
  scope: "server",
  status: "ready",
  ownership: "managed",
  version: "26.1.4",
  installationSource: {
    kind: "plugin",
    pluginName: "示例部署插件",
    installedAt: timestamp,
  },
  members: [],
  users: [
    {
      kind: "application",
      id: "app_example",
      name: "示例应用",
      serverId: sampleServer.id,
      resourceId: "app_example:deploy",
    },
  ],
  maintenance: { canRemove: false, reasonCodes: ["active_references"], affectedServerIds: [] },
};

function renderEnvironment(children: ReactNode, server: Server = sampleServer) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["servers"], { items: [server] });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭">{children}</IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("Docker 下载源摘要与独立编辑弹窗", () => {
  it("下载源常显只读配置，仅编辑入口可点击", () => {
    const html = renderEnvironment(
      <EnvironmentMirrors serverId={sampleServer.id} onEdit={vi.fn()} />,
    );

    expect(html).toContain("<h3>下载源</h3>");
    expect(html).toContain('<dl class="ops-environment-mirrors-summary">');
    expect(html).not.toContain("aria-expanded");
    expect(html.match(/<button\b/gu)).toHaveLength(1);
    expect(html).toContain("阿里云");
    expect(html).toContain("https://registry.example.com");
    expect(html).toContain("编辑下载源");
    expect(html).not.toContain("<input");
    expect(html).not.toContain('role="combobox"');
    expect(html).not.toContain("environment-dialog");
  });

  it("未设置下载源时显示自动选择和 Docker 当前配置", () => {
    const html = renderEnvironment(
      <EnvironmentMirrors serverId={sampleServer.id} onEdit={vi.fn()} />,
      { ...sampleServer, platformProfile: undefined },
    );

    expect(html).toContain("自动选择");
    expect(html).toContain("AUTO");
    expect(html).toContain("沿用 Docker 配置");
    expect(html).not.toContain("undefined");
  });

  it("独立编辑弹窗包含两个配置项与底部操作", () => {
    const html = renderEnvironment(
      <EnvironmentMirrorsEditor serverId={sampleServer.id} open onClose={vi.fn()} />,
    );

    expect(html).toContain("environment-dialog");
    expect(html).toContain("编辑下载源");
    expect(html).toContain("Docker 安装包仓库源");
    expect(html).toContain("Docker Registry 镜像地址");
    expect(html).toContain('value="https://registry.example.com"');
    expect(html).toContain("保存后不会重启 Docker。");
    expect(html).toMatch(/<footer>.*取消.*保存.*<\/footer>/u);
  });

  it("编辑弹窗关闭或被其他界面覆盖时不显示表单", () => {
    for (const state of [{ open: false }, { open: true, suspended: true }]) {
      const html = renderEnvironment(
        <EnvironmentMirrorsEditor serverId={sampleServer.id} {...state} onClose={vi.fn()} />,
      );
      expect(html).not.toContain("environment-dialog");
      expect(html).not.toContain("<input");
    }
  });
});

describe("共享环境详情展示", () => {
  it("标题下紧凑显示安装来源、安装日期和探测时间，资源标识仅保留在技术信息中", () => {
    const html = renderEnvironment(
      <SharedEnvironmentResourceDetail
        serverId={sampleServer.id}
        resource={sampleResource}
        checkedAt="2026-02-03T06:07:08Z"
        open
        onClose={vi.fn()}
      />,
    );

    const heading = html.split("</h2>")[0];
    expect(heading).toContain("Docker 容器环境");
    expect(heading).toContain("ops-environment-detail__meta");
    expect(heading).toMatch(/示例部署插件安装.*<time.*探测于.*<time/u);
    expect(heading).toContain('dateTime="2026-01-02T03:04:05.000Z"');
    expect(heading).toContain('dateTime="2026-02-03T06:07:08.000Z"');
    expect(heading.match(/<time\b[^>]*title="[^"]+"/gu)).toHaveLength(2);
    expect(heading).not.toContain("RUNTIME");
    expect(heading).not.toContain(sampleResource.id);
    expect(html).not.toContain("ops-environment-detail__summary");
    expect(html).toContain("正常");
    expect(html).toContain("26.1.4");
    expect(html).toContain("ops-environment-detail__items");
    expect(html).toContain("示例应用");
    expect(html).toContain("<h3>下载源</h3>");
    expect(html).toContain('<dl class="ops-environment-mirrors-summary">');
    expect(html).toContain(`<code title="${sampleResource.id}">${sampleResource.id}</code>`);
    expect(html).toContain("复制技术信息");
    expect(html).toContain("app_example:deploy");
    expect(html).not.toContain("<input");
  });

  it("来源未知时仍展示运行状态，未安装时不展示过期元数据", () => {
    const detail = (resource: SharedEnvironmentResource) =>
      renderEnvironment(
        <SharedEnvironmentResourceDetail
          serverId={sampleServer.id}
          resource={resource}
          open
          onClose={vi.fn()}
        />,
      );
    const unrecorded = detail({ ...sampleResource, installationSource: undefined });
    expect(unrecorded).toContain("暂无初装记录");
    expect(unrecorded).toContain("正常");
    expect(unrecorded).not.toContain("沿用主机既有运行环境");
    expect(
      detail({ ...sampleResource, ownership: "observed", installationSource: undefined }),
    ).toContain("沿用主机既有运行环境");
    const missing = detail({ ...sampleResource, status: "missing" });
    expect(missing).toContain("未安装");
    expect(missing).not.toContain("26.1.4");
    expect(missing).not.toContain('dateTime="2026-01-02T03:04:05.000Z"');
    expect(missing).toContain("<h3>下载源</h3>");
    expect(missing).toContain("编辑下载源");
    expect(missing).not.toContain("示例部署插件");
  });

  it("同一使用者只显示一次，资源引用合并标签且逐条提供复制入口", () => {
    const [app] = sampleResource.users;
    const plugin = {
      ...app,
      kind: "plugin" as const,
      name: "示例插件",
      id: "plugin_example",
      resourceId: "plugin_example:runtime",
    };
    const html = renderEnvironment(
      <SharedEnvironmentResourceDetail
        serverId={sampleServer.id}
        resource={{
          ...sampleResource,
          users: [app, plugin, { ...app, resourceId: "app_example:build" }, plugin],
        }}
        open
        onClose={vi.fn()}
      />,
    );
    expect(html).toContain("使用者 <span>2</span>");
    expect(html.match(/<dt>资源引用<\/dt>/gu)).toHaveLength(1);
    expect(html.match(/aria-label="复制资源引用 \d"/gu)).toHaveLength(3);
    for (const id of ["app_example:deploy", "plugin_example:runtime", "app_example:build"]) {
      expect(html).toContain(`<code title="${id}">${id}</code>`);
    }
  });

  it("Swarm 详情保留集群来源与成员并隐藏 Docker 下载源", () => {
    const html = renderEnvironment(
      <SharedEnvironmentResourceDetail
        serverId={sampleServer.id}
        resource={{
          ...sampleResource,
          capability: "container.orchestration",
          scope: "cluster",
          role: "manager",
          installationSource: { kind: "swarm-init", installedAt: timestamp },
          members: [{ serverId: "srv_member", name: "示例节点", role: "worker" }],
        }}
        open
        onClose={vi.fn()}
      />,
    );

    expect(html).toMatch(/<h2>.*通过 Ops 创建集群.*<time.*<\/h2>/u);
    expect(html).toContain("节点角色");
    expect(html).toContain("示例节点");
    expect(html).not.toContain("编辑下载源");
    expect(html).not.toContain("ops-environment-mirrors-summary");
  });
});
