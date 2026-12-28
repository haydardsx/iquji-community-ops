import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { SharedEnvironment } from "@/contracts/shared-environment";
import type { Server } from "@/contracts/types";
import { opsCatalogs, type TranslateFn } from "@/shared/i18n";
import { renderToStaticMarkup } from "@/test/render";
import { SharedEnvironmentPanel } from "./SharedEnvironmentPanel";
import { sharedEnvironmentKey } from "./shared-environment-api";
import {
  environmentSource,
  environmentSummaryStatus,
  environmentUsers,
} from "./shared-environment-presentation";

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

function renderPanel(environment: SharedEnvironment) {
  const client = new QueryClient();
  client.setQueryData(sharedEnvironmentKey("srv_1"), environment);
  client.setQueryData(["servers"], { items: [sampleServer] });

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭">
          <SharedEnvironmentPanel serverId="srv_1" />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("SharedEnvironmentPanel 共享运行环境界面", () => {
  it("环境概览只展示资源，使用者与技术信息留在资源详情", () => {
    const html = renderPanel(sampleEnv);

    expect(html).toContain("Docker 容器环境");
    expect(html).toContain("正常");
    expect(html).not.toContain("GitRepo");
    expect(html).not.toContain("安装 Docker");
    expect(html).not.toContain("维护范围");
  });

  it("Docker 与 Swarm 分别提供详情入口，展示版本或角色、去重用量与来源", () => {
    const docker = sampleEnv.resources[0];
    const html = renderPanel({
      ...sampleEnv,
      resources: [
        docker,
        {
          ...docker,
          id: "cluster",
          capability: "container.orchestration",
          scope: "cluster",
          version: undefined,
          role: "manager",
          installationSource: { kind: "swarm-init" },
          users: [],
        },
      ],
    });
    expect(html.match(/ops-server-fact__head/g)).toHaveLength(2);
    expect(html).toContain(
      'aria-label="Docker 容器环境 · 正常 · 26.1.4 · 2 项使用 · 暂无初装记录 · 查看详情"',
    );
    expect(html).toContain(
      'aria-label="Swarm 集群 · 正常 · 管理节点 · 暂无登记使用者 · 通过 Ops 创建集群 · 查看详情"',
    );
    expect(html).toContain(">日志<");
    expect(html).toContain(">重新检查<");
  });

  it("未配置的集群保留引用计数，隐藏过期的版本与角色", () => {
    const html = renderPanel({
      ...sampleEnv,
      resources: [
        {
          ...sampleEnv.resources[0],
          id: "cluster",
          capability: "container.orchestration",
          scope: "cluster",
          role: "worker",
          status: "missing",
        },
      ],
    });
    expect(html).toContain(">未配置<");
    expect(html).toContain(">2 项使用<");
    expect(html).toContain("尚未加入集群");
    expect(html).not.toMatch(/26\.1\.4|工作节点/);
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

describe("共享环境安装来源显示", () => {
  const t = ((key: string, params?: Record<string, string | number>) => {
    const message = opsCatalogs["zh-CN"][key as keyof (typeof opsCatalogs)["zh-CN"]] ?? key;
    return String(message).replace("{name}", String(params?.name ?? "{name}"));
  }) as TranslateFn;

  it("区分已知安装者、历史缺失与尚未安装", () => {
    const docker = sampleEnv.resources[0];
    expect(
      environmentSource(
        { ...docker, installationSource: { kind: "plugin", pluginName: "示例插件" } },
        t,
      ),
    ).toBe("由「示例插件」插件安装");
    expect(environmentSource({ ...docker, installationSource: undefined }, t)).toBe("暂无初装记录");
    expect(
      environmentSource({ ...docker, status: "missing", installationSource: undefined }, t),
    ).toBe("尚未安装 Docker");
  });

  it("区分新建 Swarm 与加入已有集群", () => {
    const swarm = {
      ...sampleEnv.resources[0],
      capability: "container.orchestration" as const,
      scope: "cluster" as const,
    };
    expect(environmentSource({ ...swarm, installationSource: { kind: "swarm-init" } }, t)).toBe(
      "通过 Ops 创建集群",
    );
    expect(environmentSource({ ...swarm, installationSource: { kind: "swarm-join" } }, t)).toBe(
      "通过 Ops 加入已有集群",
    );
  });
});
