import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { router } from "./router";

type Query = Record<string, string | undefined>;

// 运行真实路由的参数校验和加载钩子，不加载页面，也不访问工作区数据。
async function destination(path: keyof typeof router.routesByPath, input: Query = {}, hash = "") {
  const { beforeLoad, validateSearch } = router.routesByPath[path].options as {
    beforeLoad?: (context: { search: Query; location: { search: Query; hash: string } }) => unknown;
    validateSearch?: (input: Query) => Query;
  };
  const search = { operationId: input.operationId, ...validateSearch?.(input) };
  try {
    await beforeLoad?.({ search, location: { search: input, hash } });
  } catch (err) {
    if (!isRedirect(err)) throw err;
    return err.options;
  }
}

describe("历史业务链接", () => {
  const project = {
    projectId: "project_demo",
    applicationId: "app_demo",
    operationId: "operation_demo",
  };

  it("项目资料、默认来源和不完整目标均留在原页面", async () => {
    for (const query of [
      {},
      project,
      { ...project, applicationTab: "source" },
      { ...project, applicationTab: "unknown" },
      { projectId: "project_demo", applicationTab: "routes" },
      { applicationId: "app_demo", applicationTab: "logs" },
    ])
      expect(await destination("/projects", query)).toBeUndefined();
  });
  it.each(["source", "config", "logs"])("保留旧部署的 %s 分区、资产与记录身份", async (section) => {
    const target = { ...project, deploymentId: "deployment_demo" };
    expect(await destination("/projects", { ...target, applicationTab: section })).toMatchObject({
      to: "/plugins",
      replace: true,
      search: { ...target, pluginId: "iquops-deploy", tab: "deployments", section },
    });
  });
  it("旧路由页进入网关，不从应用标识猜测部署标识", async () => {
    expect(await destination("/projects", { ...project, applicationTab: "routes" })).toMatchObject({
      to: "/plugins",
      search: {
        ...project,
        pluginId: "iquops-tinyslb",
        tab: "access",
        section: "applications",
        deploymentId: undefined,
      },
    });
  });
  it("只有项目和部署标识时保留精确的服务槽位或网关路由", async () => {
    const target = { projectId: project.projectId, deploymentId: "deployment_demo" };
    expect(
      await destination("/projects", {
        ...target,
        applicationTab: "logs",
        serviceSlotKey: "web",
      }),
    ).toMatchObject({
      search: {
        ...target,
        pluginId: "iquops-deploy",
        applicationId: undefined,
        section: "logs",
        serviceSlotKey: "web",
      },
    });
    expect(
      await destination("/projects", {
        ...target,
        applicationTab: "routes",
        routeId: "route_demo",
      }),
    ).toMatchObject({
      search: { ...target, pluginId: "iquops-tinyslb", routeId: "route_demo" },
    });
  });
  it("旧服务器实例链接保留主机，缺少目标时只打开包目录", async () => {
    const target = {
      serverId: "host_demo",
      instanceId: "instance_demo",
      pluginId: "example-publisher",
      operationId: "run_demo",
    };
    expect(await destination("/servers", target, "plugins")).toMatchObject({
      to: "/plugins",
      search: { ...target, tab: "instances" },
    });
    expect(await destination("/servers", { serverId: "host_demo", tab: "plugins" })).toMatchObject({
      to: "/plugins",
      search: { serverId: "host_demo", tab: "instances" },
    });
    expect(await destination("/servers", {}, "plugins")).toMatchObject({
      to: "/plugins",
      search: { drawer: "packages" },
    });
    expect(await destination("/plugins", { tab: "instances" })).toMatchObject({
      to: "/plugins",
      search: { drawer: "packages" },
    });
    expect(
      await destination("/plugins", { tab: "instances", serverId: "host_demo" }),
    ).toBeUndefined();
    expect(await destination("/plugins", {})).toBeUndefined();
  });
  it("缺少所属插件时仅使用唯一登记的页签，不将业务目标套用到上次工作区", async () => {
    for (const target of [
      project,
      { drawer: "install", serverId: "host_demo" },
      { section: "unknown" },
      { tab: "extension" },
    ])
      expect(await destination("/plugins", { ...target, operationId: "run_demo" })).toMatchObject({
        search: { drawer: "packages", operationId: "run_demo" },
      });
    const query = { tab: "deployments", serverId: "host_demo", drawer: "install" };
    expect(await destination("/plugins", query)).toMatchObject({
      search: { ...query, pluginId: "iquops-deploy" },
    });
    for (const direct of [
      { operationId: "run_demo" },
      { drawer: "packages" },
      { instanceId: "instance_demo" },
    ])
      expect(await destination("/plugins", direct)).toBeUndefined();
    expect(
      await destination("/plugins", { drawer: "environment", serverId: "host_demo" }),
    ).toMatchObject({
      to: "/servers",
      search: { tab: "runtime", serverId: "host_demo" },
    });
  });
  it("旧穿透、监控、证书和网关入口使用各自登记的工作区", async () => {
    expect(await destination("/tunnels", { tunnelId: "tunnel_demo" })).toMatchObject({
      search: { pluginId: "iquops-frps", tab: "tunnels", tunnelId: "tunnel_demo" },
    });
    expect(
      await destination("/domain-certificates", {
        certificateId: "cert_demo",
        domainId: "domain_demo",
      }),
    ).toMatchObject({
      search: {
        pluginId: "iquops-cert",
        tab: "certificates",
        certificateId: "cert_demo",
        domainId: "domain_demo",
      },
    });
    expect(await destination("/settings", {}, "domain-certificates")).toMatchObject({
      search: { pluginId: "iquops-cert", tab: "certificates" },
    });
    expect(await destination("/swarm", { serverId: "host_demo" })).toMatchObject({
      to: "/servers",
      search: { tab: "runtime", resource: "swarm", serverId: "host_demo" },
    });
    for (const [legacy, pluginId, tab] of [
      ["frps", "iquops-frps", "instances"],
      ["readiness", "iquops-health", "monitoring"],
      ["redirects", "iquops-tinyslb", "access"],
      ["gateway", "iquops-tinyslb", "access"],
      ["jenkins", "iquops-deploy", "instances"],
      ["accounts", "iquops-cert", "accounts"],
    ]) {
      expect(await destination("/plugins", { tab: legacy, operationId: "run_demo" })).toMatchObject(
        {
          search: { pluginId, tab, operationId: "run_demo" },
        },
      );
      expect(
        await destination("/plugins", { tab: legacy, pluginId: "example-publisher" }),
      ).toBeUndefined();
    }
  });
});
