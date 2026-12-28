import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { ApplicationDeploymentConfig } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { DeploymentSetupCard } from "./DeploymentSetupCard";

function render(config?: ApplicationDeploymentConfig) {
  const client = new QueryClient();
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DeploymentSetupCard
        deploymentId="deployment_one"
        deploymentName="正式环境"
        config={config}
        onSaved={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe("部署方案逐步选择", () => {
  it("首次打开只展示来源卡片", () => {
    const html = render();
    expect(html).toContain("应用来源");
    expect(html).toContain("GIT + Jenkins 构建");
    expect(html).toContain("Docker 镜像");
    expect(html).toContain("包管理器");
    const buttons = html.match(/<button\b[^>]*>.*?<\/button>/g) ?? [];
    const upload = buttons.find((button) => button.includes("本地上传"));
    expect(upload).toContain("暂不支持");
    expect(upload).toContain('disabled=""');
    expect(html).toContain("从 Git 仓库通过 Jenkins 构建镜像");
    expect(html).not.toContain("部署方式");
    expect(html).not.toContain("裸机部署");
    expect(html).not.toContain("Kubernetes");
    expect(html).not.toContain("目标服务器");
  });

  it("应用来源已确定时展示部署方式，等待用户选择后再展开服务器", () => {
    const html = render({ sourceKind: "git" });
    expect(html).toContain("部署方式");
    expect(html).toContain("单机部署");
    expect(html).toContain("集群部署");
    expect(html).not.toContain("裸机部署");
    expect(html).not.toContain("Kubernetes");
    expect(html).not.toContain("目标服务器");
  });

  it("摘要只显示方案，服务器归入部署配置", () => {
    const single = render({ sourceKind: "git", runtimeKind: "docker" });
    expect(single).toContain("Docker");
    expect(single).not.toContain("目标服务器");
    expect(single).not.toContain("Kubernetes");
    const cluster = render({ sourceKind: "git", runtimeKind: "swarm" });
    expect(cluster).not.toContain("裸机部署");
    expect(cluster).not.toContain("Swarm 管理节点");
  });

  it("已保存摘要按部署方式只显示运行方式或集群管理方式", () => {
    const single = render({
      sourceKind: "git",
      runtimeKind: "docker",
      deploymentManagerServerId: "server_one",
    });
    expect(single).toMatch(/<dt>部署方式<\/dt><dd>单机部署<\/dd>/);
    expect(single).toMatch(/<dt>运行方式<\/dt><dd>单机 Docker<\/dd>/);

    const cluster = render({
      sourceKind: "git",
      runtimeKind: "swarm",
      deploymentManagerServerId: "server_one",
    });
    expect(cluster).toMatch(/<dt>部署方式<\/dt><dd>集群部署<\/dd>/);
    expect(cluster).toMatch(/<dt>集群管理方式<\/dt><dd>Swarm 集群<\/dd>/);
    expect(cluster).not.toContain("<dt>运行方式</dt>");
    expect(cluster).not.toMatch(/<dt>部署方式<\/dt><dd>Swarm/);
  });
});
