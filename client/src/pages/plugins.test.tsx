import { IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { PluginsPage } from "./plugins";

const route = vi.hoisted(() => ({ search: {} as Record<string, string> }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useSearch: () => route.search,
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));
vi.mock("@/app/shell", () => ({
  WorkspaceSidebar: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/features/deployments/DeploymentWorkspace", () => ({
  DeploymentWorkspace: () => <div>部署工作区示例</div>,
}));
vi.mock("@/features/plugins/PluginWorkspaceSlots", async (original) => ({
  ...(await original<typeof import("@/features/plugins/PluginWorkspaceSlots")>()),
  PluginActionSlot: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/features/plugins/CertificateSidebar", () => ({ CertificateSidebar: () => null }));
vi.mock("@/features/plugins/CertificateWorkspace", () => ({ CertificateWorkspace: () => null }));
vi.mock("@/features/plugins/PluginSidebarMaintenanceActions", () => ({
  PluginSidebarMaintenanceActions: ({
    instance,
  }: {
    instance: { id: string; serverId: string };
  }) => (
    <span data-maintenance-instance={instance.id} data-maintenance-server={instance.serverId} />
  ),
}));

const deployment = {
  id: "example",
  builtin: true,
  manifest: { id: "iquops-deploy", capabilities: ["application-deployment"] },
};
function renderEntry(client: QueryClient, search: Record<string, string> = {}) {
  route.search = search;
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <PluginsPage />
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("插件工作区入口", () => {
  it("证书默认首台服务器的唯一实例显示维护入口，深链与多实例不猜测目标", () => {
    const client = new QueryClient();
    const owner = {
      id: "cert_instance_a",
      serverId: "server_a",
      pluginId: "iquops-cert",
      packageId: "cert_package",
      status: "running",
    };
    client.setQueryData(["plugins", "packages"], {
      items: [
        {
          id: "cert_package",
          builtin: true,
          manifest: { id: owner.pluginId, capabilities: ["certificate-http01"] },
        },
      ],
    });
    client.setQueryData(["plugins", "instances"], { items: [owner] });
    client.setQueryData(["servers"], { items: [{ id: "server_a", name: "示例服务器" }] });
    const search = { pluginId: owner.pluginId, tab: "certificates" };
    expect(renderEntry(client, search)).toContain('data-maintenance-instance="cert_instance_a"');
    for (const extra of [
      { domainId: "domain_example" } as Record<string, string>,
      { certificateId: "cert_example" } as Record<string, string>,
    ]) {
      expect(renderEntry(client, { ...search, ...extra })).not.toContain(
        "data-maintenance-instance",
      );
    }
    client.setQueryData(["plugins", "instances"], {
      items: [owner, { ...owner, id: "cert_instance_other" }],
    });
    expect(renderEntry(client, search)).not.toContain("data-maintenance-instance");
  });
  it("首次读取时同步占位，包就绪后即可进入，等待无关实例不会阻塞", () => {
    const client = new QueryClient();
    const initial = renderEntry(client);
    expect(initial).toContain("ops-plugin-navigation__loading");
    expect(initial).toContain("ops-section-skeleton");
    expect(initial).not.toContain("ops-plugin-switch-trigger");
    expect(initial).not.toContain("插件未启用");
    expect(initial).toContain("管理插件包");
    client.setQueryData(["plugins", "packages"], { items: [deployment] });
    const ready = renderEntry(client);
    expect(ready).toContain("项目部署");
    expect(ready).toContain("部署工作区示例");
    expect(ready).not.toContain("ops-plugin-navigation__loading");
  });

  it("指定实例时等待归属核验，不能改选其他插件", () => {
    const client = new QueryClient();
    client.setQueryData(["plugins", "packages"], { items: [deployment] });
    const search = { instanceId: "unknown" };
    expect(renderEntry(client, search)).toContain("ops-section-skeleton");
    client.setQueryData(["plugins", "instances"], { items: [] });
    const missing = renderEntry(client, search);
    expect(missing).toContain("指定的插件实例不可用");
    expect(missing).not.toContain("部署工作区示例");
    expect(missing).not.toContain("ops-section-skeleton");
  });

  it("空目录展示管理入口，不留下空下拉按钮", () => {
    const client = new QueryClient();
    client.setQueryData(["plugins", "packages"], { items: [] });
    const empty = renderEntry(client);
    expect(empty).toContain("插件未启用");
    expect(empty).toContain("管理插件包");
    expect(empty).not.toContain("ops-plugin-switch-trigger");
  });

  it("首次查询失败可重试，刷新失败仍保留已显示的插件", async () => {
    // 静态渲染重新挂载页面时不再自动重试，便于核对失败后的可见操作。
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    const queryKey = ["plugins", "packages"];
    const fail = () =>
      client.fetchQuery({
        queryKey,
        queryFn: () => Promise.reject(new Error("加载失败")),
        retry: false,
      });
    await expect(fail()).rejects.toThrow("加载失败");
    expect(renderEntry(client)).toContain("重试");
    client.setQueryData(queryKey, { items: [deployment] });
    await expect(fail()).rejects.toThrow("加载失败");
    expect(renderEntry(client)).toContain("部署工作区示例");
  });
});
