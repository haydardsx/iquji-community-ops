import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { deploymentReadiness } from "@/features/projects/deployment-eligibility";
import { deploymentSectionPayload, formValues } from "@/features/projects/model";
import { renderToStaticMarkup } from "@/test/render";
import { DeploymentConfiguration, releaseIssue } from "./DeploymentConfiguration";

const health = { path: "/ready", statusCodes: [200, 204] };
const docker: ApplicationDeploymentConfig = {
  runtimeKind: "docker",
  sourceKind: "image",
  containerConfig: { ports: [{ name: "web", targetPort: 8080, protocol: "http" }] },
  readiness: health,
};
const swarm: ApplicationDeploymentConfig = {
  ...docker,
  runtimeKind: "swarm",
  deploymentManagerServerId: "unassigned",
  services: [],
  swarmRuntime: { overlayNetwork: "demo" },
};
function render(
  config: ApplicationDeploymentConfig,
  editor = "",
  locale: "zh-CN" | "en-US" = "zh-CN",
) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <DeploymentConfiguration
        deploymentId="dep"
        config={config}
        editor={editor}
        servers={[
          {
            id: "server-example",
            name: "示例服务器",
            publicHost: "192.0.2.3",
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ]}
        saving={false}
        disabled={false}
        onSave={vi.fn()}
        secrets={[]}
        outputs={[]}
        readiness={deploymentReadiness(config)}
        onEditor={vi.fn()}
        onPortsChange={vi.fn()}
        onChanged={vi.fn()}
      />
    </QueryClientProvider>,
    locale,
  );
}
describe("部署高级配置", () => {
  it("服务按服务器分组，变量摘要仅展示输入输出计数", () => {
    const config: ApplicationDeploymentConfig = {
      ...docker,
      services: [
        { slotKey: "api", serverId: "server-example", serviceName: "example-api" },
        { slotKey: "worker", serverId: "server-example", serviceName: "example-worker" },
      ],
      environmentVariables: [{ key: "PORT", plainValue: "8082" }, { key: "LOG_LEVEL" }],
      outputVariables: [
        { id: "endpoint", key: "SERVER_URL", visibility: "project", valueSource: "plain_text" },
      ],
    };
    const html = render(config);
    expect(html).toMatch(
      /示例服务器.*<strong>example-api<\/strong>.*<strong>example-worker<\/strong>/u,
    );
    expect(html).toContain("<dt>环境变量</dt><dd>2 <small>项</small></dd>");
    expect(html).toContain("<dt>输出变量</dt><dd>1 <small>项</small></dd>");
    expect(html).not.toMatch(/8082|LOG_LEVEL|SERVER_URL/u);
    const english = render(config, "", "en-US");
    expect(english).toContain("<dt>Environment variables</dt><dd>2 <small>items</small></dd>");
    expect(english).toContain("<dt>Output variables</dt><dd>1 <small>item</small></dd>");
  });
  it("高级配置默认展开，编辑图标保留可访问名称和各自的引导入口", () => {
    const html = render(docker);
    expect(html).toMatch(/<details[^>]+open=""[^>]*><summary>.*高级配置.*维护发布.*<\/summary>/u);
    expect(html).toContain("1 个端口 · 0 个持久卷");
    expect(html).toContain("/ready · 200, 204");
    for (const [key, name] of [
      ["services", "服务配置"],
      ["variables", "变量配置"],
      ["container", "容器配置"],
      ["health", "服务健康检查"],
      ["strategy", "发布策略"],
    ]) {
      expect(html).toContain(`aria-label="编辑${name}"`);
      expect(html).toContain(`data-ops-guide-open="deployment.${key}.edit"`);
    }
    expect(render(swarm)).toContain('aria-label="编辑Swarm 运行配置"');
    const editing = render(docker, "health");
    expect(editing).toContain('data-ops-guide-form="deployment.health"');
    expect(editing).toContain('data-ops-guide-command="deployment.health.save"');
    expect(editing).not.toContain('data-ops-guide-open="deployment.health.edit"');
  });
  it.each([
    docker,
    swarm,
  ])("待分配的服务保留名称，不把空值算作服务器或允许发布 $runtimeKind", (config) => {
    const pending = {
      ...config,
      sourceConfig: { provider: "image" as const, image: "example/app:1" },
      services: [{ serverId: "", serviceName: "example-api", slotKey: "api" }],
    };
    const html = render(pending);
    expect(html).toContain("待选择服务器");
    expect(html).toContain("example-api");
    expect(html).not.toMatch(/0\/0|服务器不在项目范围内/);
    expect(deploymentReadiness(pending)).toMatchObject({
      sourceReady: true,
      total: 0,
      servicesReady: false,
      ready: false,
    });
    expect(render(pending, "services")).not.toContain("ops-deploy-node--missing");
  });
  it.each([docker, swarm])("公共设置可独立保存并清空 $runtimeKind", (config) => {
    expect(
      deploymentSectionPayload(
        { releaseStrategy: "continuous", coexistenceConfirmed: true },
        config,
      ),
    ).toEqual({ releaseStrategy: "continuous", coexistenceConfirmed: true });
    expect(
      deploymentSectionPayload({ readinessPath: "/ready", readinessCodes: "200,204,200" }, config),
    ).toEqual({ readiness: health });
    expect(deploymentSectionPayload({ readinessPath: "" }, config)).toEqual({ readiness: null });
    const container = deploymentSectionPayload({ ports: [] }, config);
    expect(Object.keys(container)).toEqual(["containerConfig"]);
    expect(container.containerConfig?.healthCommand).toBeUndefined();
    expect(render(config)).toContain("服务健康检查");
    expect(render(config)).toContain("维护发布");
    expect(render(config, "strategy")).toContain("双代发布");
    expect(render(config, "health")).toContain("HTTP 检查路径");
  });
  it("单机不显示集群参数，未选服务器时不显示失效管理节点或零分母", () => {
    expect(render(docker)).not.toContain("Swarm 运行配置");
    expect(formValues(swarm).deploymentManagerServerId).toBe("");
    expect(render(swarm)).toContain("尚未配置服务");
    expect(render(swarm)).not.toMatch(/0\/0|unassigned/);
  });
  it("双代和维护发布都检查 HTTP 端口，双代另要求无卷、无直连端口", () => {
    const continuous = {
      ...docker,
      releaseStrategy: "continuous" as const,
      coexistenceConfirmed: true,
    };
    expect(releaseIssue(continuous)).toBe("");
    expect(releaseIssue({ ...continuous, readiness: null })).toBe("projects.healthRequired");
    expect(
      releaseIssue({
        ...continuous,
        containerConfig: { volumes: [{ name: "data", target: "/data" }] },
      }),
    ).toBe("projects.dualPorts");
    expect(
      releaseIssue({
        ...continuous,
        containerConfig: {
          ports: [{ name: "web", protocol: "http", targetPort: 80, publishedPort: 8080 }],
        },
      }),
    ).toBe("projects.dualPorts");
    expect(releaseIssue({ ...docker, containerConfig: {} })).toBe("projects.healthPortRequired");
  });
});
