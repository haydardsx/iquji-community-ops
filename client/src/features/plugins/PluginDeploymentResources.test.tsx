import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Deployment } from "@/contracts/deployments";
import { renderToStaticMarkup } from "@/test/render";
import { PluginDeploymentResources } from "./PluginDeploymentResources";

vi.mock("@iquji-community/web-component", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@iquji-community/web-component")>();
  return {
    ...actual,
    IqujiDropdownMenu: ({
      ariaLabel,
      trigger,
      items,
    }: {
      ariaLabel: string;
      trigger: ReactNode;
      items: {
        key: string;
        label?: string;
        disabled?: boolean;
        onSelect?: () => void;
        kind?: string;
      }[];
    }) => (
      <div data-menu-label={ariaLabel}>
        {trigger}
        {items
          .filter((item) => item.label)
          .map((item) => (
            <actual.IqujiButton key={item.key} disabled={item.disabled} onClick={item.onSelect}>
              {item.label}
            </actual.IqujiButton>
          ))}
      </div>
    ),
  };
});

const deployment: Deployment = {
  id: "deploy_local",
  applicationId: "app_local",
  projectId: "project_local",
  name: "本地部署",
} as Deployment;

describe("部署树操作菜单", () => {
  it("把重命名容器和删除配置放到对应部署行，并在编辑时禁用", () => {
    const html = renderToStaticMarkup(
      <PluginDeploymentResources
        pluginId="iquops-deploy"
        deployment={deployment}
        selectedDeploymentId={deployment.id}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        actionsDisabled
      />,
    );

    expect(html).toContain("重命名容器");
    expect(html).toContain("删除应用配置");
    expect(html).toMatch(/重命名容器<\/span><\/button>/);
    expect(html).toMatch(/删除应用配置<\/span><\/button>/);
    expect(html).toContain('disabled=""');
  });

  it("未提供菜单回调时不显示部署操作菜单", () => {
    const html = renderToStaticMarkup(
      <PluginDeploymentResources
        pluginId="iquops-deploy"
        deployment={deployment}
        onSelect={vi.fn()}
      />,
    );

    expect(html).not.toContain("重命名容器");
    expect(html).not.toContain("删除应用配置");
  });
});
