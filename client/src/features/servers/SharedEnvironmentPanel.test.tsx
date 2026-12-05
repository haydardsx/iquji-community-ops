import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { SharedEnvironment } from "@/contracts/shared-environment";
import type { Server } from "@/contracts/types";
import { opsCatalogs, type TranslateFn } from "@/shared/i18n";
import { renderToStaticMarkup } from "@/test/render";
import { SharedEnvironmentPanel } from "./SharedEnvironmentPanel";
import { sharedEnvironmentKey } from "./shared-environment-api";
import { environmentSummaryStatus, environmentUsers } from "./shared-environment-presentation";

vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn(), reset: vi.fn() }),
}));

vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

const timestamp = "2026-01-01T00:00:00Z";

const sampleServer: Server = {
  id: "srv_1",
  name: "演示服务器",
  publicHost: "192.0.2.10",
  port: 22,
  sshUser: "root",
  health: {
    status: "online",
    metrics: { docker: true, swarm: true, swarmControlAvailable: true, swarmRole: "manager" },
  },
  createdAt: timestamp,
  updatedAt: timestamp,
};

const sampleEnv: SharedEnvironment = {
  serverId: "srv_1",
  checkedAt: timestamp,
  resources: [
    {
      id: "res_docker",
      capability: "container.runtime",
      name: "Docker Engine",
      manager: "host",
      scope: "server",
      status: "ready",
      version: "26.1.4",
      ownership: "observed",
      members: [],
      users: [
        {
          kind: "plugin",
          id: "inst_slb",
          name: "TinySLB",
          pluginId: "iquops-tinyslb",
          serverId: "srv_1",
          resourceId: "plugin:iquops-tinyslb",
        },
        {
          kind: "application",
          id: "app_git",
          name: "GitRepo",
          pluginId: "iquops-deploy",
          serverId: "srv_1",
          resourceId: "app_git:deploy",
        },
        {
          kind: "gateway",
          id: "app_git",
          name: "GitRepo",
          pluginId: "iquops-tinyslb",
          serverId: "srv_1",
          resourceId: "app_git:gateway",
        },
      ],
      maintenance: { canRemove: false, reasonCodes: ["active_references"], affectedServerIds: [] },
    },
  ],
};

describe("SharedEnvironmentPanel 共享运行环境界面", () => {
  it("环境概览只展示资源，使用者与技术信息留在资源详情", () => {
    const client = new QueryClient();
    client.setQueryData(sharedEnvironmentKey("srv_1"), sampleEnv);
    client.setQueryData(["servers"], { items: [sampleServer] });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <SharedEnvironmentPanel serverId="srv_1" />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("Docker 容器环境");
    expect(html).toContain("正常");
    expect(html).not.toContain("GitRepo");
    expect(html).not.toContain("安装 Docker");
    expect(html).not.toContain("维护范围");
  });

  it("同一业务跨应用和网关引用只计为一个使用者", () => {
    const t = ((key: string) =>
      opsCatalogs["zh-CN"][key as keyof (typeof opsCatalogs)["zh-CN"]] ?? key) as TranslateFn;
    const users = environmentUsers(sampleEnv.resources[0].users, t);
    expect(users).toHaveLength(2);
    expect(users.find((user) => user.label === "GitRepo")?.count).toBe(2);
  });

  it("未使用的可选集群不降低服务器状态，显式依赖仍会阻断", () => {
    const cluster = {
      ...sampleEnv.resources[0],
      id: "cluster",
      capability: "container.orchestration" as const,
      scope: "cluster" as const,
      status: "missing" as const,
      users: [],
    };
    expect(environmentSummaryStatus([...sampleEnv.resources, cluster])).toBe("ready");
    expect(
      environmentSummaryStatus(sampleEnv.resources, [
        {
          capability: "container.orchestration",
          provider: "host",
          scope: "cluster",
          resourceId: "cluster",
          serverId: "srv_1",
          instanceId: "inst_1",
          status: "missing",
        },
      ]),
    ).toBe("missing");
  });
});
