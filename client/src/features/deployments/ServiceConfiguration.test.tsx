import { describe, expect, it } from "vitest";
import type { DeploymentService } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ServiceCards } from "./ServiceConfiguration";
import { addService, selectServers, serviceNameErrors, serviceReferences } from "./services";

const services: DeploymentService[] = [
  { slotKey: "svc-a", serverId: "one", serviceName: "web" },
  { slotKey: "svc-b", serverId: "two", serviceName: "api" },
  { slotKey: "svc-c", serverId: "two", serviceName: "worker" },
];

function render(rows: DeploymentService[]) {
  return renderToStaticMarkup(
    <ServiceCards
      deploymentId="deploy_example"
      ids={["one", "two"]}
      nameOf={(id) => `server-${id}`}
      services={rows}
      errors={serviceNameErrors(rows)}
      onChange={() => {}}
    />,
  );
}

describe("服务配置卡片", () => {
  it("每台服务器分组提供添加入口，仅有一个服务时隐藏移除按钮", () => {
    const html = render(services);
    expect(html).toContain("添加服务 · server-one");
    expect(html).toContain("添加服务 · server-two");
    expect(html).toContain("重命名 web");
    expect(html).not.toContain("移除 web");
    expect(html).toContain("移除 api");
    expect(html).toContain("移除 worker");
    expect(html).not.toContain("<input");
  });

  it("跨服务器重名时标出两个冲突项，格式错误时标出对应的卡片", () => {
    const html = render([
      services[0],
      { ...services[1], serviceName: " web " },
      { ...services[2], serviceName: "-worker" },
    ]);
    expect(html.match(/服务名称不能重复/g)).toHaveLength(2);
    expect(html).toContain('aria-describedby="service-name-error-svc-c"');
    expect(html).toContain("以字母或数字开头");
    expect(serviceNameErrors([{ ...services[0], serviceName: " " }]).get("svc-a")).toBe(
      "common.required",
    );
  });

  it("每台新服务器自动获得一个服务，追加服务后名称和槽位各自唯一", () => {
    const selected = selectServers([], ["one", "two"], "deploy_example", true);
    expect(selected.map((row) => row.serverId)).toEqual(["one", "two"]);
    const added = addService(selected, "two", "deploy_example");
    expect(added).toHaveLength(3);
    expect(new Set(added.map((row) => row.slotKey)).size).toBe(3);
    expect(serviceNameErrors(added).size).toBe(0);
  });

  it("待选服务器的服务随用户选择的目标保留，切回集群也不会丢失引用", () => {
    const unassigned = services.map((row) => ({ ...row, serverId: "" }));
    const assigned = services.map((row) => ({ ...row, serverId: "two" }));
    expect(selectServers(unassigned, ["two"], "deploy_example", false)).toEqual(assigned);
    expect(selectServers(unassigned, [], "deploy_example", true)).toEqual(unassigned);
    const cluster = selectServers(unassigned, ["two", "one"], "deploy_example", true);
    expect(cluster.slice(0, 3)).toEqual(assigned);
    expect(cluster[3].serverId).toBe("one");
    expect(cluster).toHaveLength(4);
  });

  it("单机切换服务器并改名后，环境变量和输出仍按原槽位检查引用", () => {
    const moved = selectServers([services[0]], ["two"], "deploy_example", false);
    const renamed = { ...moved[0], serviceName: "new-web" };
    expect(renamed.serverId).toBe("two");
    expect(
      serviceReferences(
        {
          environmentVariables: [{ key: "PORT", serviceSlotKey: "svc-a" }, { key: "GLOBAL" }],
          outputVariables: [
            {
              id: "one",
              key: "HOST",
              visibility: "project",
              valueSource: "service_host",
              serviceSlotKey: "svc-a",
            },
          ],
        },
        [renamed],
      ),
    ).toEqual(["PORT", "HOST"]);
  });
});
