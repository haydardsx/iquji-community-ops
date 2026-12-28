import { describe, expect, it } from "vitest";
import {
  matchesOperationScope,
  type OperationActivityItem,
  selectOperationActivity,
} from "./activity";
import { isPluginInfrastructureActivity, operationActivityLocation } from "./activity-location";

const operation: OperationActivityItem = {
  id: "run_example",
  action: "deploy_application",
  status: "failed",
  active: false,
  unread: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:01:00Z",
  readVersion: "failed:version",
  targetKind: "application",
  targetId: "deployment_production",
  scope: {
    navigation: "plugins",
    pluginId: "iquops-deploy",
    applicationId: "deployment_production",
    assetApplicationId: "asset_example",
    projectId: "project_example",
    serverIds: ["server_example"],
    reachable: true,
  },
};

describe("活动定位的业务归属", () => {
  it("签发账户日志直接定位账户，保留操作身份且不打开实例管理", () => {
    const account = {
      ...operation,
      action: "save_certificate_account",
      targetKind: "certificate_account",
      targetId: "account_example",
      scope: {
        pluginId: "iquops-cert",
        targetKind: "certificate_account",
        targetId: "account_example",
        serverIds: [],
      },
    };
    expect(operationActivityLocation(account)).toEqual({
      to: "/plugins",
      search: {
        operationId: operation.id,
        pluginId: "iquops-cert",
        tab: "accounts",
        accountId: "account_example",
      },
    });
    expect(isPluginInfrastructureActivity(account)).toBe(false);
  });
  it("同一应用多部署使用准确部署身份，并在资产父层聚合", () => {
    expect(
      matchesOperationScope(operation, {
        assetApplicationId: "asset_example",
        pluginId: "iquops-deploy",
      }),
    ).toBe(true);
    expect(matchesOperationScope(operation, { applicationId: "deployment_staging" })).toBe(false);
    expect(operationActivityLocation(operation)).toEqual({
      to: "/plugins",
      search: {
        operationId: operation.id,
        pluginId: "iquops-deploy",
        tab: "deployments",
        section: "source",
        projectId: "project_example",
        applicationId: "asset_example",
        deploymentId: "deployment_production",
      },
    });
    expect(isPluginInfrastructureActivity(operation)).toBe(false);
  });
  it("入口任务进入网关应用，不将路由ID误作部署ID", () => {
    const route = {
      ...operation,
      targetKind: "gateway_route",
      targetId: "route_example",
      scope: {
        pluginId: "iquops-tinyslb",
        assetApplicationId: "asset_example",
        serverIds: ["server_example"],
      },
    };
    expect(operationActivityLocation(route).search).toMatchObject({
      pluginId: "iquops-tinyslb",
      serverId: "server_example",
      routeId: "route_example",
      section: "applications",
      operationId: operation.id,
    });
  });
  it("插件签发动作按证书定位，不能被服务器target误导到实例管理", () => {
    const certificate = {
      ...operation,
      action: "invoke_plugin_action",
      scope: {
        pluginId: "iquops-cert",
        certificateId: "cert_example",
        targetKind: "server",
        targetId: "server_signer",
        instanceId: "account_example",
        serverIds: ["server_gateway", "server_signer"],
      },
    };
    expect(operationActivityLocation(certificate).search).toEqual({
      operationId: operation.id,
      pluginId: "iquops-cert",
      tab: "certificates",
      certificateId: "cert_example",
      serverId: "server_signer",
    });
    expect(isPluginInfrastructureActivity(certificate)).toBe(false);
  });
  it("实例任务保留目标服务器而不是资源锁列表首项，查询身份不丢失", () => {
    const instance = {
      ...operation,
      action: "uninstall_plugin",
      scope: {
        pluginId: "iquops-frps",
        targetKind: "server",
        targetId: "server_target",
        instanceId: "removed_instance",
        serverIds: ["server_dependency", "server_target"],
      },
    };
    expect(operationActivityLocation(instance).search).toEqual({
      operationId: operation.id,
      pluginId: "iquops-frps",
      tab: "tunnels",
      serverId: "server_target",
      instanceId: "removed_instance",
    });
    expect(isPluginInfrastructureActivity(instance)).toBe(true);
  });
  it.each([
    "install_docker_engine",
    "rebuild_docker_swarm",
  ])("共享维护 %s 回到服务器运行环境管理", (action) => {
    const shared = {
      ...operation,
      action,
      scope: {
        navigation: "servers" as const,
        section: "server-runtime" as const,
        serverIds: ["server_example"],
      },
    };
    expect(operationActivityLocation(shared)).toEqual({
      to: "/servers",
      search: {
        operationId: operation.id,
        tab: "runtime",
        resource: action.includes("swarm") ? "swarm" : "docker",
        serverId: "server_example",
      },
    });
    expect(matchesOperationScope(shared, { serverId: "server_example" })).toBe(true);
    expect(isPluginInfrastructureActivity(shared)).toBe(false);
    expect(
      matchesOperationScope(
        { ...shared, scope: { ...shared.scope, navigation: "plugins" } },
        { serverId: "server_example" },
      ),
    ).toBe(false);
  });
  it("聚合选择同范围最新红点，排除不可达、取消与其他应用，不修改未读状态", () => {
    const items = [
      operation,
      { ...operation, id: "new", updatedAt: "2026-01-01T00:02:00Z" },
      { ...operation, id: "running", active: true, unread: false, status: "running" },
      { ...operation, id: "deleted", scope: { ...operation.scope, reachable: false } },
      { ...operation, id: "cancelled", status: "cancelled" },
    ];
    const before = JSON.stringify(items);
    expect(selectOperationActivity(items, [{ assetApplicationId: "asset_example" }])?.id).toBe(
      "new",
    );
    expect(selectOperationActivity(items, [{ assetApplicationId: "other" }])).toBeUndefined();
    expect(selectOperationActivity(items, [{}], "running")?.id).toBe("running");
    expect(JSON.stringify(items)).toBe(before);
  });
});
