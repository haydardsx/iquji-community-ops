import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DeploymentCandidate } from "@/features/servers/tabs/DeploymentCandidateRow";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { PluginProjectResources } from "./PluginProjectResources";

vi.mock("@/features/plugins/PluginWorkspaceSlots", () => ({
  PluginActionSlot: ({ children }: { children: ReactNode }) => <header>{children}</header>,
  PluginResourceSlot: ({ children }: { children: ReactNode }) => children,
}));

const pluginId = "iquops-deploy";
const project = { id: "project_local", name: "本地项目" };
const app = { id: "app_local", name: "本地应用" };
const deployment = {
  id: "deploy_local",
  applicationId: app.id,
  projectId: project.id,
  name: "本地部署",
};
const candidate: DeploymentCandidate = {
  applicationId: "deploy_remote",
  parentApplicationId: "app_remote",
  applicationName: "示例应用",
  deploymentName: "预览环境",
  projectId: "project_remote",
  projectName: "示例项目",
  revision: "rev_example",
  importState: "create",
};

function renderSidebar({
  reports = [[candidate]],
  inventoryStatus = "complete",
  instanceStatus = "running",
  requiresReauthorization = false,
  fingerprint = "example-fingerprint",
  local = "ready",
}: {
  reports?: DeploymentCandidate[][];
  inventoryStatus?: string;
  instanceStatus?: string;
  requiresReauthorization?: boolean;
  fingerprint?: string;
  local?: "ready" | "empty" | "projects" | "deployments" | "project-workspace";
} = {}) {
  const client = new QueryClient();
  if (local !== "projects")
    client.setQueryData(["projects"], { items: local === "empty" ? [] : [project] });
  if (local !== "deployments")
    client.setQueryData(["deployments"], { items: local === "empty" ? [] : [deployment] });
  if (local !== "project-workspace" && local !== "empty") {
    client.setQueryData(["project-workspace", project.id], { project, applications: [app] });
  }
  const servers = reports.map((applications, index) => {
    const id = `server_${index}`;
    client.setQueryData(["server-deployments", id, fingerprint], {
      status: inventoryStatus,
      applications,
    });
    return { id, name: `示例服务器 ${index + 1}`, sshHostFingerprint: fingerprint };
  });
  client.setQueryData(["servers"], { items: servers });
  client.setQueryData([...pluginQueryKey, "instances"], {
    items: servers.map((server) => ({
      id: `instance_${server.id}`,
      pluginId,
      serverId: server.id,
      status: instanceStatus,
      requiresReauthorization,
      permissions: ["deployment-adopt"],
    })),
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <PluginProjectResources pluginId={pluginId} onSelect={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("部署插件侧栏的服务器发现", () => {
  it("未登记的应用显示应用与部署名、所属项目和服务器，并保留本地项目树", () => {
    const html = renderSidebar();
    expect(html.split("</header>")[0]).toContain("服务器部署清单");
    expect(html).not.toContain("ops-plugin-project-search");
    expect(html).toContain("服务器发现");
    expect(html).toContain(">示例应用 / 预览环境<");
    expect(html).toContain(">示例项目 · 示例服务器 1<");
    expect(html).toContain(">本地部署<");
  });

  it("本地项目列表已加载但为空时仍显示未登记应用", () => {
    const html = renderSidebar({ local: "empty" });
    expect(html).toContain("服务器发现");
    expect(html).toContain(">示例应用 / 预览环境<");
    expect(html).not.toContain("先在项目页创建项目与应用");
  });

  it("过滤本地部署、同项目内的已登记应用以及已托管和待更新的记录", () => {
    const html = renderSidebar({
      reports: [
        [
          { ...candidate, applicationId: deployment.id },
          {
            ...candidate,
            applicationId: "deploy_other",
            projectId: project.id,
            parentApplicationId: app.id,
          },
          { ...candidate, applicationId: "deploy_managed", importState: "managed" },
          { ...candidate, applicationId: "deploy_update", importState: "update" },
        ],
      ],
    });
    expect(html).toContain(">本地应用<");
    expect(html).toContain(">本地部署<");
    expect(html).not.toContain("服务器发现");
    expect(html).not.toContain("示例应用");
  });

  it("多台服务器报告同一部署时只列一次，同一应用的不同部署仍分开显示", () => {
    const html = renderSidebar({
      reports: [
        [candidate],
        [candidate, { ...candidate, applicationId: "deploy_test", deploymentName: "测试环境" }],
      ],
    });
    expect(html.match(/>示例应用 \/ 预览环境</g)).toHaveLength(1);
    expect(html).toContain(">示例应用 / 测试环境<");
    expect(html).toContain(">示例项目 · 示例服务器 2<");
  });

  it.each([
    "projects",
    "deployments",
    "project-workspace",
  ] as const)("本地 %s 尚未就绪时不把盘点结果误列为未登记应用", (local) => {
    const html = renderSidebar({ local });
    expect(html).not.toContain("服务器发现");
    expect(html).not.toContain("示例应用");
  });

  it.each([
    { requiresReauthorization: true },
    { instanceStatus: "stopped" },
    { instanceStatus: "starting" },
  ])("实例不可用时隐藏清单入口和盘点结果 %o", (options) => {
    const html = renderSidebar(options);
    expect(html).not.toContain("服务器部署清单");
    expect(html).not.toContain("服务器发现");
    expect(html).not.toContain("示例应用");
  });

  it.each([
    { inventoryStatus: "manager_required" },
    { inventoryStatus: "unscanned" },
    { fingerprint: "" },
  ])("盘点不完整或主机未核验时不显示缓存中的候选项 %o", (options) => {
    const html = renderSidebar(options);
    expect(html).toContain("服务器部署清单");
    expect(html).not.toContain("服务器发现");
    expect(html).not.toContain("示例应用");
  });
});
