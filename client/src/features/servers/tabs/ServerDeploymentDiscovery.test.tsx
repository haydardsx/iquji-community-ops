import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "@/contracts/types";
import type { ExpandableFormDialogProps } from "@/shared/ui/expandable-form-dialog";
import { renderToStaticMarkup } from "@/test/render";
import {
  type DeploymentInventory,
  type DeploymentOwnership,
  deploymentInventory,
} from "./deployment-inventory";
import { ServerDeploymentDiscovery } from "./ServerDeploymentDiscovery";

const { dialogProps } = vi.hoisted(() => ({ dialogProps: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));
vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));
vi.mock("@/shared/ui/expandable-form-dialog", () => ({
  ExpandableFormDialog: (props: ExpandableFormDialogProps) => {
    dialogProps(props);
    return (
      <section className={props.className}>
        <header>{props.title}</header>
        {props.children}
        {props.actions}
      </section>
    );
  },
}));

const server: Server = {
  id: "server_example",
  name: "示例网关服务器",
  publicHost: "192.0.2.10",
  sshHostFingerprint: "SHA256:example-fingerprint",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const report: DeploymentInventory = {
  status: "complete",
  previewId: "inventory_example",
  applications: [
    {
      applicationId: "deployment_docs",
      parentApplicationId: "application_docs",
      applicationName: "帮助中心",
      deploymentName: "正式环境",
      projectId: "project_site",
      projectName: "示例站点",
      revision: "revision_docs",
      importState: "managed",
      services: [{ serviceName: "docs-web" }],
    },
    {
      applicationId: "deployment_orders",
      applicationName: "订单服务",
      deploymentName: "测试环境",
      projectName: "示例商城",
      revision: "revision_orders",
      importState: "create",
      services: [{ serviceName: "orders-api" }],
    },
  ],
};

const localOwnership: DeploymentOwnership = {
  deploymentIds: new Set(["deployment_docs"]),
  applicationProjects: new Map([["application_docs", "project_site"]]),
};

function renderDiscovery(
  canAdopt = true,
  inventory = report,
  ownership: DeploymentOwnership | null = localOwnership,
) {
  const client = new QueryClient();
  client.setQueryData(deploymentInventory(server).queryKey, inventory);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <ServerDeploymentDiscovery
            pluginId="iquops-deploy"
            server={server}
            canAdopt={canAdopt}
            ownership={ownership ?? undefined}
            onChanged={vi.fn()}
            onClose={vi.fn()}
          />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => dialogProps.mockClear());

describe("服务器部署清单的参考布局", () => {
  it("使用专属对话框分区，工具条计数与卡片仅包含未纳管部署", () => {
    const html = renderDiscovery();
    expect(html).toContain('class="ops-deployment-dialog"');
    expect(html).toContain("服务器部署清单");
    expect(html).toContain("示例网关服务器");
    expect(html).toMatch(/ops-deployment-toolbar__count[\s\S]*?<b[^>]*>1<\/b>/);
    expect(html).toContain("未纳管部署");
    expect(html.indexOf('class="ops-deployment-toolbar"')).toBeLessThan(
      html.indexOf('class="ops-deployment-list"'),
    );
    expect(html.match(/<li class="ops-deployment-row"/g)).toHaveLength(1);
    expect(html).not.toContain("帮助中心 / 正式环境");
    expect(html).toContain("订单服务 / 测试环境");
    expect(html).not.toContain("打开应用配置");
    expect(html).toContain("接管部署");
  });

  it("保留只读扫描及精确目标，仅清单弹窗使用双列所需宽度", () => {
    const html = renderDiscovery();
    expect(html).toContain("只读扫描");
    expect(html).toContain('data-ops-guide-action="server_deployments_refresh"');
    expect(html).toContain('data-ops-guide-server="server_example"');
    expect(html).toContain('data-ops-guide-application="deployment_orders"');
    const props = dialogProps.mock.calls.at(-1)?.[0];
    expect(props).toBeDefined();
    expect(props).toHaveProperty("width", "min(92vw, 720px)");
    expect(props).not.toHaveProperty("style");
  });

  it("无接管权限时继续展示清单与扫描入口，隐藏部署接管操作", () => {
    const html = renderDiscovery(false);
    expect(html.match(/<li class="ops-deployment-row"/g)).toHaveLength(1);
    expect(html).toContain('data-ops-guide-action="server_deployments_refresh"');
    expect(html).not.toContain('data-ops-guide-action="server_deployment_adopt"');
    expect(html).not.toMatch(/<button[^>]*>[\s\S]*?>接管部署<\/button>/);
    expect(html).not.toContain("打开应用配置");
  });

  it("已纳管项目的更新与冲突不重复列出，真正远端未纳管的冲突仍可核对", () => {
    const html = renderDiscovery(true, {
      ...report,
      applications: [
        report.applications[0],
        { ...report.applications[0], importState: "update", applicationName: "已纳管待更新" },
        {
          ...report.applications[0],
          applicationId: "deployment_other",
          importState: "conflict",
          applicationName: "已有应用冲突",
        },
        {
          ...report.applications[0],
          applicationId: "deployment_project_mismatch",
          projectId: "project_remote",
          importState: "conflict",
          applicationName: "已有应用远端项目不同",
        },
        { ...report.applications[1], importState: "conflict", applicationName: "远端待核对" },
      ],
    });
    expect(html.match(/<li class="ops-deployment-row"/g)).toHaveLength(1);
    expect(html).toContain("远端待核对");
    expect(html).not.toContain("帮助中心");
    expect(html).not.toContain("已纳管待更新");
    expect(html).not.toContain("已有应用冲突");
    expect(html).not.toContain("已有应用远端项目不同");
    expect(html).toMatch(/ops-deployment-toolbar__count[\s\S]*?<b[^>]*>1<\/b>/);
  });

  it("过滤后为空时引导到对应项目，本地归属未就绪时不闪现已纳管卡片", () => {
    const managed = { ...report, applications: [report.applications[0]] };
    const empty = renderDiscovery(true, managed);
    expect(empty).toMatch(/ops-deployment-toolbar__count[\s\S]*?<b[^>]*>0<\/b>/);
    expect(empty).toContain("已纳管应用可在对应项目中查看");
    expect(empty).not.toContain('class="ops-deployment-row"');

    const pending = renderDiscovery(true, report, null);
    expect(pending).toContain("正在核对本地项目与部署归属");
    expect(pending).toContain('aria-busy="true"');
    expect(pending).not.toContain('class="ops-deployment-row"');
    expect(pending).not.toContain("已纳管应用可在对应项目中查看");
  });
});
