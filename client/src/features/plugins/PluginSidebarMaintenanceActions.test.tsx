import { beforeEach, expect, it, vi } from "vitest";
import type { PluginInstance } from "@/contracts/plugins";
import { renderToStaticMarkup } from "@/test/render";
import { PluginSidebarMaintenanceActions } from "./PluginSidebarMaintenanceActions";

const controls = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const scope = vi.hoisted(() => vi.fn());
vi.mock("@/shared/desktop/automation-controls", () => ({
  useAutomationOpener: vi.fn(),
  useAutomationScope: scope,
}));
vi.mock("@iquji-community/web-component", () => ({
  IqujiIconButton: (props: {
    label: string;
    disabled?: boolean;
    onClick: () => void;
    "data-ops-guide-action"?: string;
    "data-ops-guide-open"?: string;
    "data-ops-guide-server"?: string;
    "data-ops-guide-instance"?: string;
    "aria-description"?: string;
  }) => {
    controls.set(props.label, props);
    return (
      <button
        type="button"
        disabled={props.disabled}
        onClick={props.onClick}
        data-ops-guide-action={props["data-ops-guide-action"]}
        data-ops-guide-open={props["data-ops-guide-open"]}
        data-ops-guide-server={props["data-ops-guide-server"]}
        data-ops-guide-instance={props["data-ops-guide-instance"]}
        aria-description={props["aria-description"]}
      >
        {props.label}
      </button>
    );
  },
}));
vi.mock("@/features/plugins/CertificateHandover", () => ({ CertificateHandover: () => null }));
vi.mock("@/features/monitoring/MonitoringAgentRebind", () => ({
  MonitoringAgentRebind: () => null,
}));

const instance: PluginInstance = {
  id: "instance_example",
  serverId: "server_example",
  pluginId: "iquops-cert",
  packageId: "package_example",
  version: "1.0.0",
  status: "running",
  config: {},
  permissions: [],
};
beforeEach(() => {
  controls.clear();
  scope.mockClear();
});

it("侧栏维护使用独立作用域，不覆盖实例版本选择和升级控件", () => {
  renderToStaticMarkup(
    <PluginSidebarMaintenanceActions instance={instance} serverName="示例服务器" />,
  );
  expect(scope).toHaveBeenCalledExactlyOnceWith(
    "plugin-sidebar-maintenance",
    instance.serverId,
    "instances",
    undefined,
    undefined,
    { instanceId: instance.id, pluginId: instance.pluginId },
  );
});

it("证书入口位于侧栏动作位并保留精确服务器、实例与引导身份", () => {
  const html = renderToStaticMarkup(
    <PluginSidebarMaintenanceActions instance={instance} serverName="示例服务器" />,
  );
  const button = controls.get("接管既有证书");
  expect(html).toContain('data-ops-guide-action="certificate.handover.preview"');
  expect(button).toMatchObject({
    "data-ops-guide-open": "certificate.handover.preview/server_example",
    "data-ops-guide-server": "server_example",
    "data-ops-guide-instance": "instance_example",
    disabled: false,
  });
});

it.each([
  { status: "stopped", requiresReauthorization: false },
  { status: "running", requiresReauthorization: true },
  { status: "upgrading", requiresReauthorization: false },
] as const)("证书入口在 $status 或需重新授权时不可用", (state) => {
  renderToStaticMarkup(
    <PluginSidebarMaintenanceActions
      instance={{ ...instance, ...state }}
      serverName="示例服务器"
    />,
  );
  expect(controls.get("接管既有证书")).toMatchObject({ disabled: true });
});

it("重绑定入口仅针对所选监控实例，并保留原忙碌与授权限制", () => {
  const monitoring = {
    ...instance,
    id: "monitor_example",
    pluginId: "iquops-health",
  };
  const html = renderToStaticMarkup(
    <PluginSidebarMaintenanceActions instance={monitoring} serverName="示例服务器" />,
  );
  expect(html).toContain('data-ops-guide-action="monitoring.rebind"');
  expect(controls.get("重绑定历史 Agent")).toMatchObject({
    "data-ops-guide-server": "server_example",
    "data-ops-guide-instance": "monitor_example",
    disabled: false,
  });
  renderToStaticMarkup(
    <PluginSidebarMaintenanceActions
      instance={{ ...monitoring, status: "starting" }}
      serverName="示例服务器"
    />,
  );
  expect(controls.get("重绑定历史 Agent")).toMatchObject({ disabled: true });
});
