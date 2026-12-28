import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import {
  deploymentReadiness,
  type ServerCheck,
  swarmReadiness,
} from "@/features/projects/deployment-eligibility";
import { renderToStaticMarkup } from "@/test/render";
import { SwarmConfiguration } from "./SwarmConfiguration";

const draft = vi.hoisted(() => ({ step: 1 }));
vi.mock("@/features/deployments/deployment-draft", () => ({
  useDeploymentDraft: (_id: string, field: string, value: unknown) => [
    field === "swarm.step" ? draft.step : value,
    vi.fn(),
  ],
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

const manager: ServerCheck = {
  serverId: "a",
  role: "manager",
  clusterId: "cluster",
  eligible: true,
  reasons: [],
};
const worker = { ...manager, serverId: "b", role: "worker" };
const builder = { ...manager, serverId: "builder", clusterId: "" };
const servers = [manager, worker, builder].map(({ serverId: id }) => ({
  id,
  name: `host-${id}`,
  publicHost: `${id}.example.org`,
  createdAt: "",
  updatedAt: "",
}));
const config: ApplicationDeploymentConfig = {
  runtimeKind: "swarm",
  sourceKind: "git",
  deploymentManagerServerId: "a",
  buildServerId: "builder",
  services: [
    { serverId: "a", slotKey: "web", serviceName: "web" },
    { serverId: "b", slotKey: "api", serviceName: "api" },
    { serverId: "b", slotKey: "queue", serviceName: "queue" },
  ],
  swarmRuntime: { replicas: { api: 3 }, overlayNetwork: "apps" },
};

function render(step: number, rows: ServerCheck[] = [manager, worker, builder], state = config) {
  draft.step = step;
  const client = new QueryClient();
  client.setQueryData(["deployment-eligibility", "demo", "service", "swarm", undefined], {
    servers: [manager, worker, builder],
  });
  client.setQueryData(["deployment-eligibility", "demo", "swarm", "swarm", "a"], { servers: rows });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SwarmConfiguration
        editing={!!step}
        servers={servers}
        config={state}
        deploymentId="demo"
        disabled={false}
        saving={false}
        onEdit={vi.fn()}
        onSave={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe("Swarm 运行配置", () => {
  it("管理节点候选仅来自服务服务器，选择时不混入 Swarm 检查和发布配置", () => {
    const html = render(1, [{ ...manager, eligible: false }]);
    expect(html).toContain("host-a");
    expect(html).toContain("host-b");
    expect(html).not.toContain("host-builder");
    expect(html).not.toContain("管理 Swarm");
    expect(html).not.toContain("检查 Swarm 节点");
    expect(html).not.toContain("服务副本");
    expect(html).not.toContain("发布策略");
    expect(render(0, [], { ...config, services: [] })).not.toContain("host-a");
  });

  it("未加入集群时优先显示具体原因和处理入口，不重复角色错误", () => {
    const html = render(2, [
      {
        ...manager,
        action: "swarm",
        eligible: false,
        role: "worker",
        reasons: [
          { code: "DEPLOYMENT_MANAGER_ROLE_REQUIRED", message: "需要管理角色" },
          { code: "SWARM_NOT_INITIALIZED", message: "未加入" },
        ],
      },
      worker,
    ]);
    expect(html).toContain("未加入 Swarm 集群");
    expect(html).toContain("管理 Swarm");
    expect(html).toContain("等待管理节点就绪");
    expect(html).not.toContain("需要管理角色");
    expect(html).not.toContain("同一集群");
    expect(html).not.toContain("服务副本");
  });

  it("多服务复用同一台主机只检查一次，按每个服务的槽位显示独立副本", () => {
    const checks = render(2);
    expect(checks.match(/host-b/g)).toHaveLength(1);
    expect(checks).toContain("2/2 台服务器已就绪");
    expect(checks).toContain("同一集群");
    const replicas = render(3);
    expect(replicas.match(/type="number"/g)).toHaveLength(3);
    expect(replicas).toContain('aria-label="api 的副本数"');
    expect(replicas).toContain('value="3"');
    expect(replicas).not.toContain("覆盖网络名称");
    const network = render(4);
    expect(network).toContain("5 个副本");
    expect(network).toContain('value="apps"');
    expect(network).toContain('data-ops-guide-command="deployment.swarm.save"');
    expect(network).not.toContain("发布策略");
    expect(network).not.toContain("健康检查");
  });

  it("重返编辑时如果集群不同或服务节点失联，重新显示检查并阻止保存", () => {
    const mismatch = { ...worker, clusterId: "other" };
    expect(render(4, [manager, mismatch])).toContain("与管理节点不在同一 Swarm 集群");
    expect(render(4, [manager])).not.toContain("deployment.swarm.save");
    expect(
      deploymentReadiness(config, [manager, worker], [builder], [manager, mismatch]).clusterReady,
    ).toBe(false);
    expect(
      deploymentReadiness(config, [manager, worker], [builder], [manager, worker]).clusterReady,
    ).toBe(true);
  });

  it("管理节点必须属于服务集合，且角色与集群身份均已核验", () => {
    const ids = ["a", "b"];
    expect(swarmReadiness(ids, "builder", [manager, worker, builder]).clusterReady).toBe(false);
    expect(swarmReadiness(ids, "b", [manager, worker]).nodes[1].state).toBe("wrongRole");
    expect(swarmReadiness(ids, "a", [manager, { ...worker, clusterId: "" }]).clusterReady).toBe(
      false,
    );
    expect(deploymentReadiness({ ...config, runtimeKind: "docker" }).clusterReady).toBe(true);
  });
});
