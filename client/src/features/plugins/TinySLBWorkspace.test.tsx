import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { GatewayRouteConfig } from "@/contracts/gateway";
import { renderToStaticMarkup } from "@/test/render";
import { GatewayConsumerRoutes } from "./GatewayConsumerRoutes";
import { GatewayRoutes } from "./GatewayRoutes";
import { parseGatewayPrefill } from "./TinySLBWorkspace";

describe("网关部署地址预填", () => {
  it("完整接收部署插件提供的多个运行地址", () => {
    const result = parseGatewayPrefill(
      JSON.stringify({
        applicationId: "app_web",
        applicationName: "静态网站",
        name: "web",
        upstreams: [
          {
            id: "web-a",
            name: "web · http",
            protocol: "http",
            address: "192.0.2.10",
            port: 8080,
            weight: 2,
          },
          {
            id: "web-b",
            name: "web · http",
            protocol: "http",
            address: "192.0.2.11",
            port: 8080,
            weight: 1,
          },
        ],
      }),
    );
    expect(result?.applicationId).toBe("app_web");
    expect(result?.upstreams).toHaveLength(2);
    expect(result?.upstreams[1]?.address).toBe("192.0.2.11");
  });

  it.each([
    undefined,
    "",
    "not json",
    "[]",
    '{"applicationId":"app"}',
  ])("忽略无效预填数据 %s", (value) => expect(parseGatewayPrefill(value)).toBeUndefined());
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));
vi.mock("@/shared/operations/operation-tracker", () => ({
  useOperationTracker: () => vi.fn(),
}));

it("按应用和消费方展示入口卡片，保留转发权重、操作引导与归属导航", () => {
  const client = new QueryClient();
  const server = {
    id: "edge",
    name: "网关",
    publicHost: "192.0.2.1",
    createdAt: "",
    updatedAt: "",
  };
  const route: GatewayRouteConfig = {
    id: "entry",
    name: "站点入口",
    applicationId: "site",
    applicationName: "站点",
    status: "active",
    domainIds: ["domain"],
    rules: [{ path: "/api", pathHandling: "preserve" }],
    upstreams: [
      { id: "one", name: "主服务", protocol: "http", address: "192.0.2.10", port: 80, weight: 3 },
      { id: "two", name: "灰度", protocol: "https", address: "2001:db8::2", port: 443, weight: 1 },
    ],
  };
  client.setQueryData(["gateway-routes", server.id], { items: [route] });
  client.setQueryData(["projects"], { items: [{ id: "project", name: "示例项目" }] });
  client.setQueryData(["project-applications", "project"], {
    items: [{ id: "site", name: "站点", description: "站点前端", projectId: "project" }],
  });
  client.setQueryData(["domains"], {
    items: [{ id: "domain", name: "demo.example.com", serverIds: [server.id] }],
  });
  const external = {
    id: "unknown",
    applicationId: "proxy",
    domains: [{ name: "build.example.com", tls: true }],
    rules: [{ path: "/build" }],
    targets: [],
  };
  client.setQueryData(["plugins", "gateway", server.id], {
    status: {
      routes: {
        external,
        build: {
          ...external,
          id: "build",
          consumer: { pluginId: "iquops-deploy", kind: "jenkins-access", resourceId: "server" },
        },
      },
    },
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <GatewayRoutes server={server} />
          <GatewayConsumerRoutes serverId={server.id} />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
  expect(html.match(/<article class="ops-gateway-route-card"/g)).toHaveLength(3);
  expect(html).toContain("站点前端");
  expect(html).toContain("站点入口");
  expect(html).toContain("demo.example.com");
  expect(html).toContain("/api");
  expect(html).toContain("http://192.0.2.10:80 75%");
  expect(html).toContain("https://[2001:db8::2]:443 25%");
  for (const action of ["edit", "publish", "delete"]) {
    expect(html).toContain(`data-ops-guide-action="gateway.route.${action}"`);
  }
  expect(html).toContain("https://build.example.com");
  expect(html).toContain("无接流后端");
  expect(html).toContain("未识别来源");
  expect(html).toContain("技术信息");
  expect(html).toContain("Jenkins 访问入口");
  expect(html).toContain("前往所属插件");
});
