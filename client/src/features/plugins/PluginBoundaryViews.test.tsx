import { expect, it, vi } from "vitest";
import type { PluginPackage } from "@/contracts/plugins";
import { renderToStaticMarkup } from "@/test/render";
import { PluginDeploymentResources } from "./PluginDeploymentResources";
import {
  PluginPackageDetail,
  PluginPackageHeading,
  PluginPackageSummary,
} from "./PluginPackageDetail";
import { PluginRemovalImpact } from "./PluginRemovalImpact";

vi.mock("@/shared/operations/activity", () => ({ OperationActivityDot: () => null }));

it("同名槽位只在指定部署下选中，单部署也显示真实名称", () => {
  const view = (id: string) =>
    renderToStaticMarkup(
      <PluginDeploymentResources
        pluginId="example"
        deployment={{
          id,
          deploymentId: id,
          projectId: "project",
          applicationId: "app",
          name: id,
          createdAt: "",
          updatedAt: "",
        }}
        selectedDeploymentId="dep-b"
        onSelect={vi.fn()}
      />,
    );
  expect(view("dep-a")).toContain('title="dep-a"');
  expect(view("dep-a")).not.toContain('aria-current="page"');
  expect(view("dep-b").match(/aria-current="page"/gu)).toHaveLength(1);
});

it("移除影响展示当前版本的占用和保留策略，已移除版本不再要求解除占用", () => {
  const impact = {
    instances: 2,
    runningInstances: 1,
    environments: 3,
    activeTasks: 4,
    references: 5,
    dependents: 6,
    canDisable: false,
    canRemove: false,
  };
  const view = renderToStaticMarkup(<PluginRemovalImpact version="1.0.1" impact={impact} />);
  expect(view).toContain("当前版本 1.0.1 的关联状态");
  expect(view.match(/data-occupied="true"/gu)).toHaveLength(6);
  expect(view).toContain("远端服务和运行环境会保留");
  expect(view).toContain("移除前请先结束任务");
  for (const n of [1, 2, 3, 4, 5, 6]) expect(view).toContain(`<dd>${n}</dd>`);
  expect(
    renderToStaticMarkup(<PluginRemovalImpact version="1.0.1" removed impact={impact} />),
  ).not.toContain("移除前请先结束任务");
});

it("插件详情按当前版本展示可复制标识、声明和占用，空依赖不占用布局", () => {
  const pkg: PluginPackage = {
    id: "example@1.0.0",
    digest: "builtin",
    builtin: true,
    manifest: {
      id: "example",
      name: "示例插件",
      protocolVersion: 1,
      version: "1.0.0",
      capabilities: ["demo-capability"],
      permissions: ["status-read", "demo-read"],
      dependencies: [],
      configSchema: {},
      actions: [],
      reversible: false,
    },
    removalImpact: {
      instances: 4,
      runningInstances: 3,
      environments: 1,
      dependents: 0,
      activeTasks: 0,
      references: 0,
      canDisable: false,
      canRemove: false,
    },
  };
  const view = () =>
    renderToStaticMarkup(
      <>
        <PluginPackageHeading name={pkg.manifest.name} pkg={pkg} />
        <PluginPackageDetail pkg={pkg} usage={9} />
        <PluginPackageSummary pkg={pkg} />
      </>,
    );
  const first = view();
  expect(first).toContain("BUILTIN");
  expect(first).toContain("协议 v1");
  expect(first).toContain("复制插件标识");
  expect(first).toContain("2 项");
  expect(first).toContain("demo-capability");
  expect(first).not.toContain('data-kind="dependencies"');
  expect(first.match(/data-occupied="false"/gu)).toHaveLength(3);
  expect(first).toContain("3 个实例尚未停止");
  pkg.id = "example@2.0.0";
  pkg.manifest.version = "2.0.0";
  pkg.manifest.dependencies = [{ id: "example-base", version: "3.2.1" }];
  pkg.removalImpact = undefined;
  const second = view();
  expect(second).toContain("当前选择版本 2.0.0");
  expect(second).toContain("仍有 9 个实例使用此版本");
  expect(second).not.toContain("3 个实例尚未停止");
  expect(second).toContain("example-base");
  expect(second).toContain("3.2.1");
});
