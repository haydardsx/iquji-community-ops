import {
  IqujiButton,
  IqujiNotificationProvider,
  IqujiOverlayProvider,
} from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationSourceConfig } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationBuildArtifacts } from "./ApplicationBuildArtifacts";
import { ApplicationBuildSection } from "./ApplicationBuildSection";
import type { ApplicationBuild } from "./build-api";

const operation = vi.hoisted(() => vi.fn(() => ({ isPending: false, operationId: "" })));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: operation,
}));
vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

function renderBuildSection(
  status: string,
  options?: {
    configured?: boolean;
    dirty?: boolean;
    provider?: ApplicationSourceConfig["provider"];
    gatewayAction?: ReactNode;
  },
) {
  const client = new QueryClient();
  const run: ApplicationBuild = {
    id: "build_example",
    applicationId: "app_example",
    operationRunId: "operation_example",
    status,
    provider: options?.provider,
    commitSha: "example_fixed_revision",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:01:00Z",
  };
  client.setQueryData(["application-builds", "app_example"], { items: [run] });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <ApplicationBuildSection
            provider={options?.provider}
            applicationId="app_example"
            configured={options?.configured ?? true}
            dirty={options?.dirty ?? false}
            gatewayAction={options?.gatewayAction}
            visible
            onChanged={() => {}}
          />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

function releaseButton(markup: string) {
  const button = markup.match(/<button[^>]*data-ops-guide-action="application_release"[^>]*>/)?.[0];
  expect(button).toBeDefined();
  return button;
}

describe("应用构建记录入口", () => {
  it("批量网关入口紧跟在部署操作右侧", () => {
    const html = renderBuildSection("succeeded", {
      gatewayAction: <IqujiButton aria-label="配置网关入口" />,
    });
    const header = html.split("</header>")[0];
    const releaseIndex = header.indexOf('data-ops-guide-action="application_release"');
    const gatewayIndex = header.indexOf('aria-label="配置网关入口"');
    expect(releaseIndex).toBeGreaterThanOrEqual(0);
    expect(gatewayIndex).toBeGreaterThan(releaseIndex);
  });

  it("逐槽展示实际镜像且不为 Git 产物添加虚构的基础镜像摘要", () => {
    const markup = renderToStaticMarkup(
      <ApplicationBuildArtifacts
        artifacts={[
          {
            serviceSlotKey: "web",
            image: "example/web:release",
            imageDigest: "digest_web",
            platform: "linux/arm64",
          },
          {
            serviceSlotKey: "jobs",
            image: "example/jobs:release",
            imageDigest: "digest_jobs",
            serverId: "node_example",
          },
        ]}
      />,
    );
    for (const fact of [
      "example/web:release",
      "example/jobs:release",
      "digest_web",
      "digest_jobs",
      "linux/arm64",
      "node_example",
    ]) {
      expect(markup).toContain(fact);
    }
    expect(markup).not.toContain("基础镜像");
  });
  it("构建产物单独提供包名与版本原值，长镜像保留摘要末尾", () => {
    const packageName = "@example/production-web-application";
    const packageVersion = "2.1.0-preview.20260101.1+abcdef";
    const imageDigest = `sha256:${"0123456789abcdef".repeat(4)}`;
    const image = `registry.example.org/app@${imageDigest}`;
    const html = renderToStaticMarkup(
      <ApplicationBuildArtifacts
        artifacts={[{ serviceSlotKey: "web", image, imageDigest, packageName, packageVersion }]}
      />,
    );
    for (const value of [packageName, packageVersion, image]) {
      expect(html).toContain(`role="tooltip">${value}</span>`);
      expect(html).not.toContain(`>${value}</code>`);
    }
    expect(html).toContain('aria-label="复制包名称"');
    expect(html).toContain('aria-label="复制包版本"');
    expect(html).toContain("<span>abcdef</span></code>");
  });

  it("记录收进抽屉，构建发布入口继续显示", () => {
    const markup = renderBuildSection("failed");
    expect(markup).toContain("构建记录");
    expect(markup).toContain("构建并发布");
    expect(markup).toContain("配置已就绪");
    expect(markup).not.toContain("example_fixed_revision");
    expect(markup).not.toContain("发布编号");
  });

  it.each([
    ["git", "GIT + Jenkins 构建", "构建记录", "构建并发布"],
    ["image", "Docker 镜像", "发布记录", "发布应用"],
    ["npm", "npm", "发布记录", "发布应用"],
    ["pypi", "PyPI", "发布记录", "发布应用"],
  ] as const)("%s 的历史与发布图标在同一行，保留来源对应的操作名和记录数", (provider, source, records, submit) => {
    const markup = renderBuildSection("succeeded", { provider });
    const header = markup.split("</header>")[0];
    expect(header.match(/<button\b/g)).toHaveLength(2);
    expect(header).toContain(`aria-label="${records} (1)"`);
    expect(header).toContain('class="ops-build-section__count"');
    expect(header).not.toContain(source);
    expect(header).not.toContain("Swarm 集群目标");
    expect(releaseButton(header)).toContain(`aria-label="配置已就绪 · ${submit}"`);
    expect(releaseButton(header)).not.toContain("disabled");
    expect(markup).not.toContain("ops-build-section__status");
    expect(markup).not.toContain("iquji-diagnostic-banner");
    expect(markup).not.toContain("⌘");
  });

  it("发布卡片不重复显示部署方式", () => {
    const markup = renderBuildSection("succeeded", { provider: "image" });
    expect(markup).not.toContain("单机 Docker");
    expect(markup).not.toContain("Swarm");
    expect(markup).not.toContain("集群");
  });

  it("活动任务与未保存修改同时存在时保留两个提示，不显示就绪状态", () => {
    const markup = renderBuildSection("executing", { dirty: true });
    expect(markup).toContain("未保存修改");
    expect(markup).toContain("当前已有发布任务");
    expect(markup).not.toContain("配置就绪");
    expect(releaseButton(markup)).toContain('aria-label="构建并发布"');
    expect(releaseButton(markup)).toContain('disabled=""');
  });

  it("先前操作仍待确认时允许重试，不随新配置的禁用条件一起锁定", () => {
    operation.mockReturnValueOnce({ isPending: false, operationId: "operation_example" });
    const markup = renderBuildSection("failed", { configured: false });
    expect(markup).toContain("重试构建确认");
    expect(releaseButton(markup)).toContain('aria-label="重试构建确认"');
    expect(releaseButton(markup)).not.toContain("disabled");
  });

  it("记录收起时仍识别活动构建，保留构建记录并避免重复提交", () => {
    const markup = renderBuildSection("executing");
    expect(markup).toContain("当前已有发布任务");
    expect(markup).toContain("构建记录");
    expect(markup).not.toContain("查看构建记录");
    expect(releaseButton(markup)).toContain('aria-label="构建并发布"');
    expect(releaseButton(markup)).toContain('disabled=""');
  });

  it("按本次快照标记容器发布的运行阶段", () => {
    const markup = renderBuildSection("running", { provider: "image" });
    expect(markup).toContain("部署容器服务");
    expect(markup).not.toContain("Jenkins 队列");
  });

  it("存在未保存修改时展示保存提醒并禁用构建发布", () => {
    const markup = renderBuildSection("succeeded", { dirty: true });
    expect(markup).toContain("未保存修改");
    expect(releaseButton(markup)).toContain('aria-label="构建并发布"');
    expect(releaseButton(markup)).toContain('disabled=""');
  });

  it("配置未完善时展示补全指引并禁用构建发布", () => {
    const markup = renderBuildSection("succeeded", { configured: false });
    expect(markup).toContain("待完善配置");
    expect(releaseButton(markup)).toContain('aria-label="构建并发布"');
    expect(releaseButton(markup)).toContain('disabled=""');
  });
});
