import { IqujiOverlayProvider } from "@iquji-community/web-component";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationDeploymentConfig, ApplicationSourceConfig } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ApplicationSourceSection } from "./ApplicationConfigSections";
import { ApplicationContainerOverview } from "./ApplicationContainerOverview";
import { ApplicationRuntimeOverview } from "./ApplicationRuntimeOverview";
import { ApplicationSourceOverview } from "./ApplicationSourceOverview";
import { type ApplicationForm, formValues } from "./model";

vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ navigate: vi.fn() }),
}));

function SourceSectionHarness({
  sourcePath,
  source,
}: {
  sourcePath?: string;
  source?: ApplicationSourceConfig;
}) {
  const form = useForm<ApplicationForm>({
    defaultValues: formValues({
      sourceConfig: source ?? {
        provider: "git",
        repositoryUrl: "https://github.com/example/demo-app.git",
        refType: "branch",
        ref: "main",
        jenkinsfilePath: "Jenkinsfile",
        sourcePath: sourcePath ?? ".",
      },
    }),
  });
  return (
    <IqujiOverlayProvider>
      <ApplicationSourceSection disabled={false} form={form} secrets={[]} servers={[]} />
    </IqujiOverlayProvider>
  );
}

describe("应用来源与发布配置卡片", () => {
  it("Docker 来源独立显示镜像卡片", () => {
    const html = renderToStaticMarkup(
      <SourceSectionHarness source={{ provider: "image", image: "example/web:1" }} />,
    );
    expect(html).toContain("Docker 镜像");
    expect(html).toContain('name="source.image"');
    expect(html).not.toContain("Git 仓库地址");
  });

  it("既有 PyPI 配置按容器入口参数编辑", () => {
    const html = renderToStaticMarkup(
      <SourceSectionHarness
        source={{
          provider: "pypi",
          baseImage: "example/python:3",
          packageName: "sample",
          version: "1.0",
          command: ["serve"],
        }}
      />,
    );
    expect(html).toContain("PyPI");
    expect(html).toContain("包管理器");
    expect(html).toContain('name="source.baseImage"');
    expect(html).toContain("镜像默认启动命令");
    expect(html).toContain("ops-form-section");
    expect(html).toContain("ops-command-embedded");
    expect(html).toContain("ops-command-field__body");
    expect(html).toContain("python:3.12-slim");
    expect(html).not.toContain("ops-config-panel__body");
    expect(html).not.toContain("ops-command-card");
    expect(html).not.toContain("添加参数");
    expect(html).not.toContain("格式化");
    expect(html).not.toContain("Jenkinsfile");
  });

  it("将源码仓库与构建环境分为两张清晰卡片，并在收起高级设置时展示源码目录摘要", () => {
    const markup = renderToStaticMarkup(<SourceSectionHarness sourcePath="apps/backend" />);
    expect(markup).toContain("源码仓库");
    expect(markup).toContain("构建环境");
    expect(markup).toContain("Git 仓库地址");
    expect(markup).toContain("构建机器 (Jenkins 节点)");
    expect(markup).toContain("高级设置");
    expect(markup).toContain("源码目录：apps/backend");
  });
});

describe("应用只读概览分区", () => {
  const sampleConfig: ApplicationDeploymentConfig = {
    applicationId: "application_example",
    deploymentManagerServerId: "server_1",
    placement: { eligibleServerIds: ["server_1"] },
    sourceConfig: {
      provider: "git",
      repositoryUrl: "https://github.com/example/demo-app.git",
      refType: "branch",
      ref: "main",
      jenkinsfilePath: "Jenkinsfile",
      sourcePath: "apps/api",
    },
    swarmRuntime: {
      overlayNetwork: "app-net",
      releaseStrategy: "continuous",
      readiness: { path: "/healthz", statusCodes: [200, 204] },
      coexistenceConfirmed: true,
      ports: [{ name: "web", protocol: "http", targetPort: 8080 }],
      volumes: [{ name: "data", target: "/var/lib/data" }],
      logCommand: ["tail", "-n", "100", "/var/log/app.log"],
      services: [{ slotKey: "api", serviceName: "demo-api", replicas: 2 }],
    },
  };

  it("来源概览展示直观设置行，并保留编辑配置引导触发按钮", () => {
    const html = renderToStaticMarkup(
      <IqujiOverlayProvider>
        <ApplicationSourceOverview
          config={sampleConfig}
          disabled={false}
          onEdit={vi.fn()}
          secrets={[]}
          servers={[]}
        />
      </IqujiOverlayProvider>,
    );
    expect(html).toContain("iquji-settings-section");
    expect(html).toContain("https://github.com/example/demo-app.git");
    expect(html).toContain("apps/api");
    expect(html).toContain('data-ops-guide-open="application.source"');
  });

  it("来源 provider 为空时默认回退到 Git 展示，不出现空包名 @ 符号", () => {
    const html = renderToStaticMarkup(
      <IqujiOverlayProvider>
        <ApplicationSourceOverview
          config={{
            ...sampleConfig,
            sourceConfig: { provider: "" } as unknown as ApplicationSourceConfig,
          }}
          disabled={false}
          onEdit={vi.fn()}
          secrets={[]}
          servers={[]}
        />
      </IqujiOverlayProvider>,
    );
    expect(html).toContain("Git + Jenkins");
    expect(html).not.toContain(">@<");
  });

  it("运行编排概览展示 Swarm 管理节点、调度主机与覆盖网络", () => {
    const html = renderToStaticMarkup(
      <IqujiOverlayProvider>
        <ApplicationRuntimeOverview
          config={sampleConfig}
          disabled={false}
          onEdit={vi.fn()}
          servers={[
            {
              id: "server_1",
              name: "prod-node",
              publicHost: "192.0.2.10",
              port: 22,
              sshUser: "root",
              status: "healthy",
              health: {
                metrics: { swarm: true, swarmControlAvailable: true },
              },
              createdAt: "2026-01-01T00:00:00Z",
              updatedAt: "2026-01-01T00:00:00Z",
            },
          ]}
        />
      </IqujiOverlayProvider>,
    );
    expect(html).toContain("prod-node");
    expect(html).toContain("app-net");
    expect(html).toContain("编辑编排与服务");
    expect(html).toContain("ops-field-help-trigger");
    expect(html).not.toContain("指定部署 Swarm 管理节点、允许调度主机与覆盖网络。");
  });

  it("容器概览展示就绪策略、端口表格、持久卷表格与命令清单，并将说明收进问号气泡", () => {
    const html = renderToStaticMarkup(
      <IqujiOverlayProvider>
        <ApplicationContainerOverview
          config={sampleConfig}
          disabled={false}
          onSave={vi.fn()}
          saving={false}
        />
      </IqujiOverlayProvider>,
    );
    expect(html).toContain("双代不停机发布");
    expect(html).toContain("/healthz");
    expect(html).toContain("8080");
    expect(html).toContain("/var/lib/data");
    expect(html).toContain("tail -n 100 /var/log/app.log");
    expect(html).toContain('data-ops-guide-action="application_log_configure"');
    expect(html).toContain("ops-field-help-trigger");
    expect(html).not.toContain("声明容器内部服务端口与协议。");
    expect(html).not.toContain("按需编辑容器启动入口、健康探针、日志查询与初始化脚本。");
  });
});
