import { IqujiOverlayProvider } from "@iquji-community/web-component";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationDeploymentConfig, ApplicationSourceConfig } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationSourceSection } from "./ApplicationConfigSections";
import { ApplicationSourceOverview } from "./ApplicationSourceOverview";
import { ApplicationSourcePanel } from "./ApplicationSourcePanel";
import { type ApplicationForm, deploymentSectionPayload, formValues } from "./model";

vi.mock("@/features/deployments/DeploymentServerPicker", () => ({
  DeploymentServerPicker: ({ phase }: { phase: string }) => <div data-phase={phase} />,
}));

const gitSource = {
  provider: "git",
  repositoryUrl: "https://example.org/team/example-service.git",
  refType: "branch",
  ref: "main",
  jenkinsfilePath: "Jenkinsfile",
  sourcePath: "apps/api",
} as const;

const gitConfig: ApplicationDeploymentConfig = {
  sourceKind: "git",
  runtimeKind: "swarm",
  sourceConfig: gitSource,
  buildServerId: "server_example",
  environmentVariables: [
    { key: "BUILD_REGION", stage: "build", plainValue: "never-display-value" },
    { key: "RUNTIME_VARIABLE", stage: "runtime" },
  ],
};

function SourceHarness({
  config,
  step,
  advanced,
}: {
  config: ApplicationDeploymentConfig;
  step: number;
  advanced: boolean;
}) {
  const form = useForm<ApplicationForm>({ defaultValues: formValues(config) });
  return (
    <IqujiOverlayProvider>
      <ApplicationSourceSection
        disabled={false}
        form={form}
        secrets={[]}
        servers={[]}
        deploymentId="deployment_example"
        runtimeKind="docker"
        advanced={advanced}
        step={step}
        onAdvancedChange={vi.fn()}
        onReadyChange={vi.fn()}
        onEdit={vi.fn()}
      />
    </IqujiOverlayProvider>
  );
}

function edit(config: ApplicationDeploymentConfig, step: number, advanced = false) {
  return renderToStaticMarkup(<SourceHarness config={config} step={step} advanced={advanced} />);
}

describe("部署来源原位编辑", () => {
  it("来源编辑保留引导与提交入口，不显示抽屉或重复标题", () => {
    const html = renderToStaticMarkup(
      <IqujiOverlayProvider>
        <ApplicationSourcePanel
          config={{ sourceKind: "image", runtimeKind: "docker" }}
          deploymentId="deployment_example"
          servers={[]}
          secrets={[]}
          editing
          disabled={false}
          saving={false}
          onEditingChange={vi.fn()}
          onSave={vi.fn()}
        />
      </IqujiOverlayProvider>,
    );
    expect(html).toContain('data-ops-guide-form="application.source"');
    expect(html).toContain('data-ops-guide-command="submit"');
    expect(html).toContain('data-ops-guide-command="close"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain(">来源配置<");
  });

  it("Git 仅展开当前步骤，构建参数不泄露变量值，高级配置按需显示", () => {
    const first = edit(gitConfig, 1);
    expect(first).toContain("仓库与版本");
    expect(first).toContain('name="source.repositoryUrl"');
    expect(first).not.toContain("构建服务器");
    const second = edit(gitConfig, 2);
    expect(second).toContain('data-phase="build"');
    expect(second).not.toContain('name="source.repositoryUrl"');
    const third = edit(gitConfig, 3);
    expect(third).toContain("构建参数");
    expect(third).toContain("BUILD_REGION");
    expect(third).not.toContain("RUNTIME_VARIABLE");
    expect(third).not.toContain("never-display-value");
    expect(third).not.toContain("Jenkinsfile");
    const advanced = edit(gitConfig, 3, true);
    expect(advanced).toContain("Jenkinsfile");
    expect(advanced).toContain('name="source.sourcePath"');
    expect(advanced).toContain('name="source.registryMirrorUrl"');
    expect(advanced).toContain('data-ops-guide-field="registry.mode"');
  });

  it("Docker 来源仅显示镜像地址与可选镜像源", () => {
    const config = { sourceKind: "image", runtimeKind: "docker" } as const;
    const html = edit(config, 1);
    expect(html).toContain('name="source.image"');
    expect(html).not.toContain('name="source.registryMirrorUrl"');
    expect(html).not.toContain("Jenkins");
    const advanced = edit(config, 1, true);
    expect(advanced).toContain('name="source.registryMirrorUrl"');
    expect(advanced).not.toContain('data-ops-guide-field="registry.mode"');
  });

  it("软件包按版本、基础镜像、启动命令分步编辑", () => {
    const sourceConfig: ApplicationSourceConfig = {
      provider: "pypi",
      baseImage: "example/python:3",
      packageName: "sample",
      version: "1.0",
      command: ["serve"],
    };
    const first = edit({ sourceConfig }, 1);
    expect(first).toContain("PyPI");
    expect(first).toContain("包管理器与版本");
    expect(first).not.toContain('name="source.baseImage"');
    const second = edit({ sourceConfig }, 2);
    expect(second).toContain('name="source.baseImage"');
    expect(second).toContain("python:3.12-slim");
    const third = edit({ sourceConfig }, 3);
    expect(third).toContain("ops-command-embedded");
    expect(third).not.toContain("Jenkins");
  });
});

describe("来源摘要", () => {
  it("Git 栏保留主机、仓库名与分支，独立复制原值并保留编辑引导入口", () => {
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={gitConfig}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[]}
        servers={[
          {
            id: "server_example",
            name: "示例构建服务器",
            publicHost: "192.0.2.10",
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ]}
      />,
    );
    expect(html).toContain('class="ops-source-summary"');
    expect(html).not.toContain("iquji-settings-section__rows");
    expect(html).toContain(">https://example.org</span>");
    expect(html).toContain(">/…/</span>");
    expect(html).toContain(">example-service.git</span>");
    expect(html).toContain(`role="tooltip">${gitSource.repositoryUrl}</span>`);
    expect(html).toContain('aria-label="复制Git 仓库地址"');
    expect(html).toContain("ops-source-summary__ref");
    expect(html).toContain(">main</code>");
    expect(html).toContain('aria-label="复制分支 (Branch)"');
    expect(html).toContain("示例构建服务器");
    expect(html).toContain("无认证（公开仓库）");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain(">4 项<");
    expect(html).toContain("展开");
    expect(html).toContain('class="ops-source-summary__body" hidden=""');
    expect(html).toContain('aria-label="复制源码子目录"');
    expect(html).toContain('aria-label="复制Jenkinsfile 路径"');
    expect(html).toContain("关闭同步");
    expect(html).toContain('data-ops-guide-open="application.source"');
    expect(html).toContain('aria-label="编辑仓库配置"');
    expect(html).not.toContain(">编辑<");
    expect(html).not.toContain("ops-field-help-trigger");
    expect(html).not.toContain(">来源配置<");
  });

  it("无中间目录的 SSH 地址保持原样，镜像源与同步仓库显示实际配置", () => {
    const repositoryUrl = "ssh://git.example.org:2222/service.git";
    const registryMirrorUrl = "https://mirror.example.org";
    const imageRepository = "registry.example.org/team/service";
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={{
          ...gitConfig,
          sourceConfig: { ...gitSource, repositoryUrl, registryMirrorUrl },
          deliveryConfig: { registrySync: { enabled: true, imageRepository } },
        }}
        disabled
        onEdit={vi.fn()}
        secrets={[]}
        servers={[]}
      />,
      "en-US",
    );
    expect(html).toContain(`>${repositoryUrl}</code>`);
    expect(html).not.toContain("/…/");
    expect(html).toContain(registryMirrorUrl);
    expect(html).toContain(imageRepository);
    expect(html).toContain("4 items");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Expand");
    expect(html).toContain('class="ops-source-summary__body" hidden=""');
    expect(html).toMatch(/<button[^>]*data-ops-guide-open="application.source"[^>]*disabled/);
  });

  it("长镜像简写显示且保留完整复制值", () => {
    const image = `registry.example.org/mail@sha256:${"1234567890abcdef".repeat(4)}`;
    const sourceConfig = { provider: "image", image } as const;
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={{ sourceKind: "image", sourceConfig }}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[]}
        servers={[]}
      />,
    );
    expect(html).toContain('aria-label="复制镜像与版本"');
    expect(html).toContain(`role="tooltip">${image}</span>`);
    expect(html).not.toContain(`>${image}</code>`);
    expect(formValues({ sourceConfig }).source.image).toBe(image);
  });

  it("镜像来源默认收起高级配置并保留继承的镜像源", () => {
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={{ sourceKind: "image", sourceConfig: { provider: "image", image: "redis:7" } }}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[]}
        servers={[]}
      />,
    );
    expect(html).toContain('class="ops-source-summary"');
    expect(html).not.toContain("iquji-settings-section__rows");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("高级配置");
    expect(html).toContain(">1 项<");
    expect(html).toContain("展开");
    expect(html).toContain('class="ops-source-summary__body" hidden=""');
    expect(html).toContain("使用服务器的 Docker 镜像源");
    expect(html).not.toContain("同步构建镜像");
  });

  it("软件包直接显示包版本、基础镜像和启动命令，不显示空的高级配置", () => {
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={{
          sourceKind: "package",
          sourceConfig: {
            provider: "npm",
            packageName: "@example/service",
            version: "1.2.3",
            baseImage: "node:22",
            command: ["npm", "start"],
          },
        }}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[]}
        servers={[]}
      />,
    );
    expect(html).toContain("@example/service@1.2.3");
    expect(html).toContain("node:22");
    expect(html).toContain("npm start");
    expect(html).toContain('aria-label="复制启动命令"');
    expect(html).toContain('aria-label="编辑来源配置"');
    expect(html).not.toContain("高级配置");
  });

  it("Git 仓库和提交号独立复制，凭据仅显示已脱敏的摘要", () => {
    const ref = "0123456789".repeat(4);
    const authSecretRef = "reference-for-test-only";
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={{
          ...gitConfig,
          sourceConfig: { ...gitSource, ref, refType: "commit", authSecretRef },
        }}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[
          {
            id: "secret_example",
            name: "示例凭据",
            assetType: "text",
            secretRef: authSecretRef,
            maskedSummary: "**** 1234",
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ]}
        servers={[]}
      />,
    );
    for (const value of [gitSource.repositoryUrl, ref]) {
      expect(html).toContain(`role="tooltip">${value}</span>`);
    }
    expect(html).toContain("**** 1234");
    expect(html).not.toContain(authSecretRef);
    expect(html).not.toContain("复制拉取认证凭据");
  });

  it.each([
    "git",
    "image",
    "package",
  ] as const)("未配置的 %s 来源不影响独立保存变量", (sourceKind) => {
    const config = { sourceKind, runtimeKind: "docker" as const };
    const html = renderToStaticMarkup(
      <ApplicationSourceOverview
        config={config}
        disabled={false}
        onEdit={vi.fn()}
        secrets={[]}
        servers={[]}
      />,
    );
    expect(html).toContain("尚未配置来源");
    expect(html).not.toContain("GIT + Jenkins 构建");
    expect(formValues(config).source.provider).toBe(sourceKind);
    expect(deploymentSectionPayload({ variables: [], outputs: [] }, config)).toEqual({
      environmentVariables: [],
      outputVariables: [],
    });
  });
});
