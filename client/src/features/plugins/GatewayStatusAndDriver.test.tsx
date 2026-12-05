import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { GatewayHealth } from "@/contracts/gateway";
import type { Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { GatewayDriverPanel } from "./GatewayDriverPanel";
import { PluginInstallDrawer } from "./PluginInstallDrawer";

vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({}),
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("@/shared/ui/inspector-drawer", () => ({
  InspectorDrawer: ({
    open,
    title,
    children,
  }: {
    open: boolean;
    title: ReactNode;
    children?: ReactNode;
  }) =>
    open ? (
      <div data-testid="inspector-drawer">
        <h1>{title}</h1>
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

describe("统一插件实例与旧管理入口", () => {
  it.each([
    "driver",
    "status",
  ] as const)("旧 %s 深链进入同一网关实例并显示真实路由摘要", (initialSection) => {
    const html = renderWithClient(
      <PluginInstallDrawer
        pluginId="iquops-tinyslb"
        open
        onClose={vi.fn()}
        serverId={sampleServer.id}
        initialSection={initialSection}
      />,
    );
    expect(html).toContain("网关实例");
    expect(html).not.toContain("返回概览");
    expect(html).toContain('data-ops-guide-action="plugin.driver"');
    expect(html).toContain('data-ops-guide-action="plugin.gateway-health"');
    expect(html).toContain("2 条路由");
    expect(html).toContain("查看路由");
    expect(html).not.toContain("Docker Engine");
    expect(html).not.toContain('role="tablist"');
  });

  it("缺少可管理集群时保留驱动引导且不宣称可直接安装", () => {
    const html = renderWithClient(
      <GatewayDriverPanel
        server={sampleServer}
        metrics={{ docker: true, swarm: false, traefik: false }}
        onInstall={vi.fn()}
      />,
      (client) => client.setQueryData(["plugins", "instances"], { items: [], total: 0 }),
    );
    expect(html).toContain("需要就绪的 Swarm 管理节点");
    expect(html).toContain('data-ops-guide-action="plugin.install-driver"');
    expect(html).toContain("disabled");
  });

  it("运行与构建使用同一实例，构建入口不创建第二套生命周期", () => {
    const html = renderWithClient(
      <PluginInstallDrawer pluginId="iquops-deploy" open onClose={vi.fn()} />,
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
    expect(html).toContain('data-ops-guide-object="srv_edge"');
    expect(html).toContain("应用运行");
    expect(html).toContain("Jenkins 构建");
    expect(html).toContain("启用构建");
    expect(html.match(/data-ops-guide-object="inst_deploy"/g)).toHaveLength(1);
    expect(html).toContain('data-ops-guide-action="plugin.install-build"');
    expect(html).not.toContain('data-ops-guide-action="plugin.uninstall"');
    expect(html).not.toContain('role="tablist"');
  });

  it("首次网关只提供一个启用动作，不要求先后安装实例和驱动", () => {
    const html = renderWithClient(
      <PluginInstallDrawer
        pluginId="iquops-tinyslb"
        open
        onClose={vi.fn()}
        serverId={sampleServer.id}
      />,
      (client) => client.setQueryData([...pluginQueryKey, "instances"], { items: [], total: 0 }),
    );
    expect(html).toContain("启用网关");
    expect(html.match(/data-ops-guide-action="plugin.install"/g)).toHaveLength(1);
    expect(html).not.toContain('data-ops-guide-action="plugin.install-driver"');
  });

  it("实例深链不能静默切换为指定服务器上的其他实例", () => {
    const html = renderWithClient(
      <PluginInstallDrawer
        pluginId="iquops-tinyslb"
        open
        onClose={vi.fn()}
        serverId={sampleServer.id}
        instanceId="missing-instance"
        initialSection="instance"
      />,
    );
    expect(html).toContain("目标不可用");
    expect(html).not.toContain('data-ops-guide-action="plugin.configure"');
  });
});
