import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { DeploymentCandidateRow, DeploymentServiceSummary } from "./DeploymentCandidateRow";

const image = `registry.example.org/demo/app@sha256:${"ab".repeat(32)}`;
const applicationId = "app_3f74f7c1-c3eb-4e92-ba4c-dd54324c93cb";

describe("服务器部署清单的技术摘要", () => {
  it("分别简写和复制镜像、版本及标识，保留登记操作的完整目标", () => {
    const volume = { source: `${applicationId}-data`, target: "/data" };
    const html = renderToStaticMarkup(
      <DeploymentCandidateRow
        candidate={{
          applicationId,
          importState: "legacy",
          revision: "f0".repeat(32),
          localRevision: "ea".repeat(32),
          missingNodes: ["node_1234567890abcdef1234567890abcdef"],
          services: [
            { serviceName: "web", image, volumes: [volume] },
            { serviceName: "worker", volumes: [volume] },
          ],
        }}
        onAdopt={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    expect(html).toContain(`data-ops-guide-application="${applicationId}"`);
    for (const label of ["部署标识", "镜像与版本", "本机版本", "远端版本", "部署节点"]) {
      expect(html).toContain(`aria-label="复制${label}"`);
    }
    expect(html.match(/aria-label="复制卷名称"/g)).toHaveLength(1);
    for (const value of [image, applicationId]) {
      expect(html).toContain(`role="tooltip">${value}<`);
      expect(html).not.toContain(`>${value}</code>`);
    }
    expect(html).toContain("…");
    expect(html).not.toMatch(/<button\b(?:(?!<\/button>)[\s\S])*<button\b/);
  });

  it("同一应用的部署可按名称和标识区分，无写入权限时只预览", () => {
    const owner = "app_9e70c633-8082-45f0-9019-c5accd0e9468";
    const html = renderToStaticMarkup(
      <DeploymentCandidateRow
        candidate={{
          applicationId,
          parentApplicationId: owner,
          applicationName: "示例站点",
          deploymentName: "测试环境",
          importState: "create",
          revision: "f0".repeat(32),
        }}
        canAdopt={false}
        onAdopt={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    expect(html).toContain("示例站点 / 测试环境");
    expect(html).toContain('aria-label="复制所属应用标识"');
    expect(html).toContain(`role="tooltip">${owner}<`);
    expect(html).toContain(`role="tooltip">${applicationId}<`);
    expect(html).not.toContain("server_deployment_adopt");
  });

  it("Worker 的镜像摘要保留服务名与状态，短服务名不增加复制按钮", () => {
    const html = renderToStaticMarkup(
      <DeploymentServiceSummary service={{ serviceName: "web", image, status: "running" }} />,
    );
    expect(html).toContain("web");
    expect(html).toContain("running");
    expect(html).toContain('aria-label="复制镜像与版本"');
    expect(html.match(/<button\b/g)).toHaveLength(1);
  });

  it("部署卡片分开呈现标题、项目、元信息及底部操作，详情默认收起", () => {
    const candidate = {
      applicationId: "deployment-example",
      applicationName: "示例应用",
      deploymentName: "测试环境",
      projectName: "示例项目",
      revision: "revision-example",
      importState: "managed",
      services: [{ serviceName: "web" }],
    };
    const html = renderToStaticMarkup(
      <DeploymentCandidateRow candidate={candidate} onAdopt={vi.fn()} onConfigure={vi.fn()} />,
    );
    expect(html).toContain('class="ops-deployment-row__icon"');
    expect(html).toContain(
      'class="ops-deployment-row__identity"><strong title="示例应用 / 测试环境">示例应用 / 测试环境</strong><span title="示例项目">示例项目</span>',
    );
    expect(html).toContain('class="ops-deployment-row__meta"');
    expect(html).toContain('data-state="managed"');
    const summary = html.match(/class="ops-deployment-row__meta"[\s\S]*?<\/div>/)?.[0];
    expect(summary).toContain("1 个");
    expect(summary).toContain("环境");
    expect(summary).toContain('<strong title="测试环境">测试环境</strong>');
    expect(summary).not.toContain("部署名称");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/class="ops-deployment-details"[^>]*hidden=""/);
    expect(html).toContain("打开应用配置");
    expect(html.indexOf("部署详情")).toBeLessThan(html.indexOf("打开应用配置"));
    const expandedHtml = renderToStaticMarkup(
      <DeploymentCandidateRow
        candidate={candidate}
        expanded
        onAdopt={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    expect(expandedHtml).toContain('aria-expanded="true"');
    expect(expandedHtml).not.toMatch(/class="ops-deployment-details"[^>]*hidden=""/);
  });

  it("标题和元信息被省略时仍提供完整名称，不改变详情和接管目标", () => {
    const name = "示例商城订单与售后协作服务";
    const environment = "预发布回归验证环境";
    const project = "跨区域协作与订单管理示例项目";
    const html = renderToStaticMarkup(
      <DeploymentCandidateRow
        candidate={{
          applicationId,
          applicationName: name,
          deploymentName: environment,
          projectName: project,
          revision: "revision-example",
          importState: "create",
        }}
        onAdopt={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    expect(html).toContain(`<strong title="${name} / ${environment}">`);
    expect(html).toContain(`<span title="${project}">${project}</span>`);
    expect(html).toContain(`<strong title="${environment}">${environment}</strong>`);
    expect(html).toContain(`data-ops-guide-application="${applicationId}"`);
    expect(html).toContain('aria-expanded="false"');
  });
});
