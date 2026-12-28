import { describe, expect, it } from "vitest";
import type { GatewayHealth } from "@/contracts/gateway";
import type { PluginInstance } from "@/contracts/plugins";
import type { RuntimeCheck } from "@/features/servers/api";
import { pluginInstancePresentation } from "./plugin-instance-presentation";
import {
  aggregatePurposeState,
  pluginProbeChecks,
  pluginPurposes,
  resolvePluginTarget,
} from "./plugin-purpose";

function instance(pluginId: string, overrides: Partial<PluginInstance> = {}): PluginInstance {
  return {
    id: "instance-a",
    serverId: "server-a",
    pluginId,
    packageId: "package-a",
    version: "1.0.0",
    status: "running",
    config: {},
    permissions: [],
    ...overrides,
  };
}

const gateway: GatewayHealth = {
  serverId: "server-a",
  checkedAt: "2026-01-01T00:00:00Z",
  status: { driver: "traefik", applications: {}, targets: {}, routes: {} },
};

function dependency(status: NonNullable<PluginInstance["sharedDependencies"]>[number]["status"]) {
  return {
    capability: "container.runtime" as const,
    provider: "host" as const,
    scope: "server" as const,
    resourceId: "docker-a",
    serverId: "server-a",
    instanceId: "instance-a",
    status,
  };
}

function check(
  target: PluginInstance,
  status: string,
  driver?: string,
  state?: string,
): RuntimeCheck {
  return {
    status,
    details: {
      pluginId: target.pluginId,
      instanceId: target.id,
      kind: driver ? "driver" : "instance",
      driver,
      state,
    },
  };
}

describe("插件用途状态", () => {
  it("已有运行实例添加构建能力时使用配置入口，构建实例同时保留运行用途", () => {
    const runtime = instance("iquops-deploy", { config: { role: "runtime" } });
    const runtimeRows = pluginPurposes(runtime.pluginId, runtime);
    expect(runtimeRows.find((row) => row.id === "runtime")?.action).toBe("view");
    expect(runtimeRows.find((row) => row.id === "build")).toMatchObject({
      state: "missing",
      action: "build",
    });

    const build = { ...runtime, config: { role: "build" } };
    const buildRows = pluginPurposes(build.pluginId, build, { jenkins: true });
    expect(buildRows.map(({ state, action }) => ({ state, action }))).toEqual([
      { state: "ready", action: "view" },
      { state: "ready", action: "view" },
    ]);
  });

  it("构建能力未探测和已知不可用分别显示待核验与待配置", () => {
    const build = instance("iquops-deploy", { config: { role: "build" } });
    expect(pluginPurposes(build.pluginId, build)[1].state).toBe("unknown");
    expect(pluginPurposes(build.pluginId, build, { jenkins: false })[1].state).toBe("pending");
  });

  it.each([
    ["installing", "working"],
    ["upgrading", "working"],
    ["stopping", "working"],
    ["failed", "failed"],
    ["stopped", "stopped"],
    ["unrecognized", "unknown"],
  ])("实例状态 %s 不会被视为可用", (status, expected) => {
    const target = instance("iquops-deploy", { status });
    expect(pluginPurposes(target.pluginId, target)[0].state).toBe(expected);
  });

  it("共享环境缺失、版本冲突和无法核验不会显示为业务可用", () => {
    for (const status of ["missing", "unavailable", "version_conflict", "unknown"] as const) {
      const target = instance("iquops-deploy", { sharedDependencies: [dependency(status)] });
      expect(pluginPurposes(target.pluginId, target)[0].state).toBe(
        status === "unknown" ? "unknown" : "pending",
      );
    }
  });

  it("SSH 失联后不继续把旧的运行信息显示为可用", () => {
    const target = instance("iquops-deploy", { config: { role: "build" } });
    expect(
      pluginPurposes(target.pluginId, target, { ssh: false, jenkins: true }).map(
        (row) => row.state,
      ),
    ).toEqual(["unknown", "unknown"]);
  });

  it("穿透服务零副本属于正常空闲，失联时仍须重新核验", () => {
    const target = instance("iquops-frps");
    expect(pluginPurposes(target.pluginId, target, { frpsIdle: true })[0].state).toBe("idle");
    expect(pluginPurposes(target.pluginId, target, { frpsIdle: true, ssh: false })[0].state).toBe(
      "unknown",
    );
  });

  it("主机监控状态独立于业务探活实例，服务器失联时不复用成功记录", () => {
    const rows = pluginPurposes("iquops-health", undefined, { agent: true });
    expect(rows).toHaveLength(1);
    expect(rows.find((row) => row.id === "monitoring")?.state).toBe("ready");
    expect(pluginPurposes("iquops-health", undefined, { agent: true, ssh: false })[0].state).toBe(
      "unknown",
    );
  });

  it("网关流量必须取得有效状态才能确认可用，未查询的服务器保留待核验", () => {
    const target = instance("iquops-tinyslb");
    const unverified = pluginPurposes(target.pluginId, target, { traefik: true });
    expect(unverified[1].state).toBe("unknown");
    expect(aggregatePurposeState(unverified)).toBe("unknown");
    const verified = pluginPurposes(target.pluginId, target, { traefik: true }, gateway);
    expect(verified[1].state).toBe("ready");
    expect(aggregatePurposeState(verified)).toBe("ready");
  });

  it("网关旧快照不能覆盖正在操作、失败或共享依赖阻断", () => {
    const cases: [Partial<PluginInstance>, string][] = [
      [{ status: "installing" }, "working"],
      [{ status: "failed" }, "failed"],
      [{ status: "stopped" }, "unknown"],
      [{ status: "unrecognized" }, "unknown"],
      [{ sharedDependencies: [dependency("missing")] }, "pending"],
      [{ sharedDependencies: [dependency("unknown")] }, "unknown"],
    ];
    for (const [overrides, expected] of cases) {
      const target = instance("iquops-tinyslb", overrides);
      expect(pluginPurposes(target.pluginId, target, { traefik: true }, gateway)[1].state).toBe(
        expected,
      );
    }
  });

  it("安装中缺少转发组件不会提前变成待配置或允许重复配置", () => {
    const target = instance("iquops-tinyslb", { status: "installing" });
    expect(pluginPurposes(target.pluginId, target, { traefik: false }, gateway)[1]).toMatchObject({
      state: "working",
      action: "view",
    });
  });

  it("网关错误和 SSH 失联优先于上次成功快照", () => {
    const target = instance("iquops-tinyslb");
    const failed = { ...gateway, status: { ...gateway.status, lastError: "reload failed" } };
    expect(pluginPurposes(target.pluginId, target, { traefik: true }, failed)[1].state).toBe(
      "failed",
    );
    expect(pluginPurposes(target.pluginId, target, { ssh: false }, gateway)[1].state).toBe(
      "unknown",
    );
  });

  it("没有网关实例时不能绕过实例安装而单独安装驱动", () => {
    const rows = pluginPurposes("iquops-tinyslb");
    expect(rows[0].action).toBe("install");
    expect(rows[1]).toMatchObject({ state: "missing", action: "none" });
  });

  it.each([
    "iquops-cert",
    "iquops-health",
    "external-plugin",
    "iquops-tinyslb",
  ])("%s 的重新探测失败会覆盖旧健康记录，并能从后续成功探测恢复", (pluginId) => {
    const target = instance(pluginId, {
      health: { status: "healthy", runtimeKind: "monitoring-agent" },
    });
    expect(
      pluginPurposes(pluginId, target, {}, undefined, [check(target, "danger")])[0].state,
    ).toBe("failed");
    const oldFailure = {
      ...target,
      health: { status: "unhealthy", runtimeKind: "monitoring-agent" },
    };
    expect(
      pluginPurposes(pluginId, oldFailure, {}, undefined, [check(target, "success")])[0].state,
    ).toBe("ready");
  });

  it("未核验、缺少对应探测、其他实例或其他插件的探测均不能证明当前实例可用", () => {
    const target = instance("iquops-cert", {
      health: { status: "healthy", runtimeKind: "monitoring-agent" },
    });
    const otherInstance = { ...target, id: "other-instance" };
    const otherPlugin = { ...target, pluginId: "other-plugin" };
    for (const checks of [
      [],
      [check(target, "warning")],
      [check(target, "unexpected")],
      [check(otherInstance, "success")],
      [check(otherPlugin, "success")],
    ]) {
      expect(pluginPurposes(target.pluginId, target, {}, undefined, checks)[0].state).toBe(
        "unknown",
      );
    }
  });

  it("生命周期和共享依赖优先于成功或失败的历史探测", () => {
    for (const [status, expected] of [
      ["installing", "working"],
      ["stopped", "stopped"],
      ["failed", "failed"],
    ]) {
      const target = instance("iquops-cert", { status, health: { status: "unhealthy" } });
      expect(
        pluginPurposes(target.pluginId, target, {}, undefined, [check(target, "success")])[0].state,
      ).toBe(expected);
    }
    const target = instance("iquops-cert", { sharedDependencies: [dependency("missing")] });
    expect(
      pluginPurposes(target.pluginId, target, {}, undefined, [check(target, "success")])[0].state,
    ).toBe("pending");
  });

  it("部署用途各自消费匹配的驱动检查，构建失败不误报运行失败", () => {
    const target = instance("iquops-deploy", { config: { role: "build" } });
    const checks = [
      check(target, "success"),
      check(target, "success", "container"),
      check(target, "danger", "build"),
    ];
    expect(
      pluginPurposes(target.pluginId, target, { jenkins: true }, undefined, checks).map(
        (row) => row.state,
      ),
    ).toEqual(["ready", "failed"]);
    checks[1] = check(target, "danger", "container");
    expect(
      pluginPurposes(target.pluginId, target, { jenkins: true }, undefined, checks).map(
        (row) => row.state,
      ),
    ).toEqual(["failed", "failed"]);
  });

  it("驱动尚未核验不会被安装状态或旧指标覆盖成可用", () => {
    const target = instance("iquops-deploy", { config: { role: "build" } });
    const checks = [check(target, "success"), check(target, "warning", "container")];
    expect(
      pluginPurposes(
        target.pluginId,
        target,
        { docker: true, jenkins: true },
        undefined,
        checks,
      ).map((row) => row.state),
    ).toEqual(["unknown", "unknown"]);
  });

  it("网关驱动明确待配置和失败不会被成功快照覆盖", () => {
    const target = instance("iquops-tinyslb");
    const checks = [
      check(target, "success"),
      check(target, "warning", "ingress", "pending_configuration"),
    ];
    expect(
      pluginPurposes(target.pluginId, target, { traefik: true }, gateway, checks)[1].state,
    ).toBe("pending");
    checks[1] = check(target, "danger", "ingress");
    expect(
      pluginPurposes(target.pluginId, target, { traefik: true }, gateway, checks)[1].state,
    ).toBe("failed");
  });

  it("穿透驱动故障不能被空闲标记掩盖，缺少核验保留未知", () => {
    const target = instance("iquops-frps");
    const checks = [check(target, "success"), check(target, "danger", "tunnel")];
    expect(
      pluginPurposes(target.pluginId, target, { frpsIdle: true }, undefined, checks)[0].state,
    ).toBe("failed");
    expect(pluginPurposes(target.pluginId, target, { frps: false, frpsIdle: false })[0].state).toBe(
      "failed",
    );
    expect(
      pluginPurposes(target.pluginId, target, { frps: false, frpsStatus: "unknown" })[0].state,
    ).toBe("unknown");
    checks[1] = check(target, "success", "tunnel");
    expect(
      pluginPurposes(target.pluginId, target, { frps: true, frpsIdle: true }, undefined, checks)[0]
        .state,
    ).toBe("idle");
  });

  it("松散服务器健康数据只保留能核对实例身份的记录", () => {
    const valid = check(instance("iquops-cert"), "success");
    expect(pluginProbeChecks([valid, null, 1, [], { details: null }, { details: {} }])).toEqual([
      valid,
    ]);
    expect(pluginProbeChecks({ checks: [valid] })).toBeUndefined();
  });
});

describe("插件详情目标", () => {
  const runtime = instance("iquops-deploy");
  const otherServer = instance("iquops-deploy", { id: "instance-b", serverId: "server-b" });
  const otherPlugin = instance("iquops-frps", { id: "instance-frps" });
  const instances = [runtime, otherServer, otherPlugin];

  it("指定实例时严格核对插件和服务器，禁止静默换成别的实例", () => {
    expect(resolvePluginTarget(instances, runtime.pluginId, runtime.serverId, runtime.id)).toEqual({
      instance: runtime,
      mismatch: false,
    });
    for (const id of ["missing", otherServer.id, otherPlugin.id]) {
      expect(resolvePluginTarget(instances, runtime.pluginId, runtime.serverId, id)).toMatchObject({
        mismatch: true,
      });
      expect(resolvePluginTarget(instances, runtime.pluginId, runtime.serverId, id).instance).toBe(
        undefined,
      );
    }
  });

  it("相同插件在一台主机有多条记录时必须指定实例", () => {
    const second = { ...runtime, id: "another-instance" };
    const all = [...instances, second];
    expect(resolvePluginTarget(all, runtime.pluginId, runtime.serverId)).toEqual({
      instance: undefined,
      mismatch: true,
    });
    expect(resolvePluginTarget(all, runtime.pluginId, runtime.serverId, second.id).instance).toBe(
      second,
    );
  });

  it("只有实例目标时定位其服务器，主动选择新服务器后按该服务器查找", () => {
    expect(resolvePluginTarget(instances, runtime.pluginId, undefined, otherServer.id)).toEqual({
      instance: otherServer,
      mismatch: false,
    });
    expect(resolvePluginTarget(instances, runtime.pluginId, otherServer.serverId)).toEqual({
      instance: otherServer,
      mismatch: false,
    });
    expect(resolvePluginTarget(instances, runtime.pluginId, "empty-server")).toMatchObject({
      mismatch: false,
    });
  });
});

describe("FRPS 实例与隧道分开展示", () => {
  it("待命时不会误报隧道运行，服务器探测结果优先于实例快照", () => {
    const frps = instance("iquops-frps", { health: { status: "healthy", idle: true } });
    expect(pluginInstancePresentation(frps).label).toBe("pluginPurpose.state.idle");
    expect(pluginInstancePresentation(frps, { frpsStatus: "running" }).label).toBe(
      "plugins.status.running",
    );
    expect(pluginInstancePresentation({ ...frps, requiresReauthorization: true }).label).toBe(
      "pluginWorkspace.reauthorize",
    );
  });
});
