import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { GatewayHealth } from "@/contracts/gateway";
import type { Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { DeploymentInstancesDrawer } from "./DeploymentInstancesDrawer";
import { HealthWorkspace } from "./HealthWorkspace";
import { ServerInstanceActions } from "./ServerInstanceActions";
import { ServerInstanceCard } from "./ServerInstanceCard";
import { TinySLBWorkspace } from "./TinySLBWorkspace";

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({}),
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: ({
    className,
    open,
    size,
    title,
    children,
  }: {
    className?: string;
    open: boolean;
    size?: string;
    title?: ReactNode;
    children?: ReactNode;
  }) =>
    open ? (
      <div role="dialog" className={className} data-size={size}>
        <h2>{title}</h2>
        {children}
      </div>
    ) : null,
}));

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

const timestamp = "2026-01-01T00:00:00Z";

const sampleServer: Server = {
  id: "srv_edge",
  name: "edge-node",
  publicHost: "192.0.2.10",
  port: 22,
  sshUser: "root",
  health: {
    status: "online",
    metrics: {
      docker: true,
      dockerVersion: "26.1.4",
      swarm: true,
      swarmControlAvailable: true,
      swarmRole: "manager",
      traefik: true,
      traefikImage: "traefik:v3.7@sha256:0123456789abcdef0123456789abcdef",
    },
  },
  createdAt: timestamp,
  updatedAt: timestamp,
};

const sampleGatewayHealth: GatewayHealth = {
  serverId: "srv_edge",
  checkedAt: timestamp,
  status: {
    driver: "traefik",
    applications: {},
    targets: {},
    routes: {
      route_active: {
        id: "route_active",
        applicationId: "app_1",
        revision: "revision-active",
        domains: [{ name: "git.example.invalid", tls: true }],
        rules: [{ path: "/", pathHandling: "prefix" }],
        targets: [
          {
            id: "task-web-example",
            slotKey: "main",
            generation: "",
            address: "192.0.2.11",
            port: 3000,
            weight: 1,
            state: "active",
            health: { path: "/healthz", statusCodes: [200] },
            observation: {
              healthy: true,
              successes: 3,
              failures: 0,
              observedAt: timestamp,
            },
          },
        ],
        httpsOnly: false,
      },
      route_empty: {
        id: "route_empty",
        applicationId: "app_1",
        revision: "revision-empty",
        domains: [{ name: "git.example.invalid", tls: false }],
        rules: [{ path: "/", pathHandling: "prefix" }],
        targets: [],
        httpsOnly: false,
      },
    },
  },
};

function renderWithClient(children: ReactNode, setup?: (client: QueryClient) => void) {
  const client = new QueryClient();
  client.setQueryData([...pluginQueryKey, "packages"], { items: [], total: 0 });
  client.setQueryData(["servers"], { items: [sampleServer] });
  client.setQueryData(["server-health", sampleServer.id], {
    serverHealth: sampleServer.health,
  });
  client.setQueryData([...pluginQueryKey, "instances"], {
    items: [
      {
        id: "inst_slb",
        serverId: sampleServer.id,
        pluginId: "iquops-tinyslb",
        packageId: "pkg_slb",
        version: "1.0.0",
        status: "running",
        health: { status: "healthy" },
        config: {},
        permissions: [],
      },
    ],
    total: 1,
  });
  client.setQueryData(["plugins", "gateway", sampleServer.id], sampleGatewayHealth);
  setup?.(client);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">{children}</IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("服务器实例管理", () => {
  it("监控摘要与其他实例共用一层分隔，未安装探针时不留空分区", () => {
    const renderHealth = (installed: boolean) =>
      renderWithClient(<HealthWorkspace serverId={sampleServer.id} />, (client) => {
        client.setQueryData(["monitoring-agents"], {
          items: installed
            ? [
                {
                  serverId: sampleServer.id,
                  status: "online",
                  lastHeartbeatAt: timestamp,
                  version: "linux-amd64",
                },
              ]
            : [],
        });
        client.setQueryData(["monitoring-servers"], { items: [] });
      });
    const html = renderHealth(true);
    expect(html).toContain('<dl class="ops-monitoring-instance__facts">');
    expect(html).toContain("最近心跳");
    expect(html).toContain("linux-amd64");
    expect(html).not.toContain("ops-server-instance__integrated");
    const empty = renderHealth(false);
    expect(empty).not.toContain("ops-monitoring-instance__facts");
    for (const view of [html, empty]) {
      expect(view).toContain("启用监控");
      expect(view).toContain('data-ops-guide-action="plugin.install"');
      expect(view).not.toContain("安装实例");
    }
  });

  it("当前服务器保留实例操作、日志和更多菜单，不显示路由诊断入口或第二份服务器列表", () => {
    const html = renderWithClient(<TinySLBWorkspace serverId={sampleServer.id} />);
    expect(html).toContain("edge-node");
    expect(html).not.toContain("ops-plugin-infra-split__sidebar");
    expect(html).toContain('data-ops-guide-action="plugin.configure"');
    expect(html).toContain('data-ops-guide-menu="plugin.maintenance"');
    expect(html).toContain('aria-label="日志"');
    expect(html).not.toContain('data-ops-guide-action="plugin.gateway-health"');
    expect(html).not.toContain('data-ops-guide-action="plugin.driver"');
    expect(html).not.toContain("查看路由");
    expect(html).not.toContain("路由与后端");
    expect(html).not.toContain("ops-gateway-driver");
    expect(html).not.toContain("Docker Engine");
    expect(html).not.toContain('role="tablist"');
  });

  it("关联域名网格放在服务器信息卡内，显示解析状态并独立提供刷新操作", () => {
    const html = renderWithClient(<TinySLBWorkspace serverId={sampleServer.id} />, (client) => {
      client.setQueryData(["domains"], {
        items: [
          {
            id: "domain-demo",
            name: "demo.example.com",
            serverIds: [sampleServer.id],
          },
        ],
      });
      client.setQueryData(["domain-dns-check", "domain-demo"], {
        domainId: "domain-demo",
        domainName: "demo.example.com",
        status: "matched",
        observedAddresses: [sampleServer.publicHost],
        bindings: [
          {
            serverId: sampleServer.id,
            serverName: sampleServer.name,
            publicHost: sampleServer.publicHost,
            status: "matched",
            expectedAddresses: [sampleServer.publicHost],
            observedAddresses: [sampleServer.publicHost],
          },
        ],
        checkedAt: timestamp,
      });
    });
    const serverCard = html.indexOf('class="ops-server-instance"');
    const domainGrid = html.indexOf('class="ops-gateway-domains"');
    expect(serverCard).toBeGreaterThanOrEqual(0);
    expect(domainGrid).toBeGreaterThan(serverCard);
    expect(html).toContain("demo.example.com");
    expect(html).toContain("解析正确");
    expect(html).toContain("核验解析 demo.example.com");
  });

  it("服务器与实例对话框保留双栏和引导入口，运行与构建共用一个实例", () => {
    const html = renderWithClient(
      <DeploymentInstancesDrawer pluginId="iquops-deploy" open onClose={vi.fn()} />,
      (client) => {
        client.setQueryData([...pluginQueryKey, "instances"], {
          items: [
            {
              id: "inst_deploy",
              serverId: sampleServer.id,
              pluginId: "iquops-deploy",
              packageId: "pkg_deploy",
              version: "1.2.0",
              status: "running",
              config: { role: "runtime" },
              permissions: [],
            },
          ],
          total: 1,
        });
      },
    );
    expect(html).toContain('role="dialog" class="ops-plugin-infrastructure" data-size="lg"');
    expect(html).toContain("<h2>服务器与实例</h2>");
    expect(html).toContain('data-ops-guide-action="plugin.install-list"');
    expect(html).toContain("ops-plugin-infra-split__sidebar");
    expect(html).toContain("ops-plugin-infra-split__main");
    expect(html).toContain('data-ops-guide-object="srv_edge"');
    expect(html).toContain('aria-label="搜索服务器名称或地址"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("复制服务器地址");
    expect(html).not.toMatch(/受管部署|服务器部署清单/);
    expect(html.match(/<article class="ops-plugin-capability"/g)).toHaveLength(2);
    expect(html).toContain("应用运行");
    expect(html).toContain("容器运行时已就绪");
    expect(html).toContain("Jenkins 构建");
    expect(html).toContain("尚未启用 Jenkins 构建");
    expect(html).toContain("启用构建");
    expect(html.match(/data-ops-guide-object="inst_deploy"/g)).toHaveLength(1);
    expect(html).toContain('data-ops-guide-action="plugin.install-build"');
    expect(html).not.toContain('data-ops-guide-action="plugin.uninstall"');
    expect(html).not.toContain('role="tablist"');
  });

  it("构建角色使用配置入口，实例停止后不再显示能力就绪", () => {
    const html = renderWithClient(
      <DeploymentInstancesDrawer pluginId="iquops-deploy" open onClose={vi.fn()} />,
      (client) =>
        client.setQueryData([...pluginQueryKey, "instances"], {
          items: [
            {
              id: "inst_build",
              serverId: sampleServer.id,
              pluginId: "iquops-deploy",
              packageId: "pkg_deploy",
              version: "1.2.0",
              status: "stopped",
              config: { role: "build" },
              permissions: [],
            },
          ],
          total: 1,
        }),
    );
    expect(html).toContain("已停止");
    expect(html).toContain("配置访问入口");
    expect(html).toContain('data-ops-guide-open="server.jenkins.bind/srv_edge"');
    expect(html).not.toContain("已就绪");
    expect(html).not.toContain("启用构建");
    expect(html).not.toContain("受管部署");
  });

  it("首次网关只提供一个安装实例动作，不要求先后安装实例和驱动", () => {
    const html = renderWithClient(
      <ServerInstanceCard kind="gateway" server={sampleServer} docker />,
      (client) => client.setQueryData([...pluginQueryKey, "instances"], { items: [], total: 0 }),
    );
    expect(html).toContain("安装网关实例");
    expect(html.match(/data-ops-guide-action="plugin.install"/g)).toHaveLength(1);
    expect(html).not.toContain('data-ops-guide-action="plugin.install-driver"');
  });

  it("FRPS 卡片显示容器运行状态，隧道是否活动由隧道行呈现", () => {
    const html = renderWithClient(
      <ServerInstanceCard
        kind="frps"
        server={sampleServer}
        instance={{
          id: "inst_frps",
          serverId: sampleServer.id,
          pluginId: "iquops-frps",
          packageId: "pkg_frps",
          version: "1.0.0",
          status: "running",
          health: { status: "healthy", idle: true },
          config: {},
          permissions: [],
        }}
        docker
      />,
      (client) =>
        client.setQueryData([...pluginQueryKey, "instances"], {
          items: [
            {
              id: "inst_frps",
              serverId: sampleServer.id,
              pluginId: "iquops-frps",
              packageId: "pkg_frps",
              version: "1.0.0",
              status: "running",
              health: { status: "healthy", idle: true },
              config: {},
              permissions: [],
            },
          ],
          total: 1,
        }),
    );
    expect(html).toContain("运行中");
    expect(html).not.toContain("待命");
  });

  it("实例深链不能静默切换为指定服务器上的其他实例", () => {
    const html = renderWithClient(
      <ServerInstanceActions
        pluginId="iquops-tinyslb"
        open
        onClose={vi.fn()}
        serverId={sampleServer.id}
        instanceId="missing-instance"
      />,
    );
    expect(html).toContain("目标不可用");
    expect(html).not.toContain('data-ops-guide-action="plugin.configure"');
  });
});
