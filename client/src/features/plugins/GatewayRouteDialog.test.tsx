import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { GatewayRouteConfig } from "@/contracts/gateway";
import type { Domain } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { GatewayRouteDialog } from "./GatewayRouteDialog";

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: ({
    children,
    actions,
    title,
    description,
    className,
    width,
  }: {
    children: ReactNode;
    actions?: ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    className?: string;
    width?: string;
  }) => (
    <section className={className} data-width={width}>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
      <footer>{actions}</footer>
    </section>
  ),
}));

const domain: Domain = {
  id: "domain-demo",
  name: "demo.example.test",
  serverIds: ["server-demo"],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const route: GatewayRouteConfig = {
  id: "route-demo",
  applicationId: "application-demo",
  applicationName: "示例站点",
  name: "站点入口",
  domainIds: [domain.id],
  status: "draft",
  rules: [{ path: "/", pathHandling: "preserve" }],
  upstreams: [
    {
      id: "target-main",
      name: "主服务",
      protocol: "http",
      address: "192.0.2.20",
      port: 8080,
      weight: 1,
    },
  ],
};

function renderDialog(overrides: Partial<Parameters<typeof GatewayRouteDialog>[0]> = {}) {
  return renderToStaticMarkup(
    <GatewayRouteDialog
      route={route}
      applications={[{ id: route.applicationId, name: route.applicationName }]}
      domains={[domain]}
      entries={[]}
      onChoose={vi.fn()}
      chooseRequired={false}
      busy={false}
      onClose={vi.fn()}
      onSave={vi.fn()}
      {...overrides}
    />,
  );
}

it("按参考分区排列应用、域名、路径与目标，单条路径不留删除按钮空列", () => {
  const html = renderDialog();
  expect(html).toContain('class="ops-form-dialog ops-gateway-route-dialog"');
  expect(html).toContain('data-width="min(94vw, 760px)"');
  expect(html).toContain("编辑应用入口");
  expect(html).toContain("发布到网关才会转发流量");
  const identity = html.indexOf("ops-gateway-route-form__identity");
  const domains = html.indexOf("ops-gateway-route-form__domains");
  const path = html.indexOf('aria-label="访问路径"');
  const targets = html.indexOf('aria-label="转发目标"');
  expect(identity).toBeGreaterThan(-1);
  expect(identity).toBeLessThan(domains);
  expect(domains).toBeLessThan(path);
  expect(path).toBeLessThan(targets);
  expect(html).toContain("入口名称");
  expect(html).toContain("demo.example.test");
  expect(html).toContain("访问路径");
  expect(html).toContain("转发目标");
  expect(html).not.toContain('data-removable="true"');
  expect(html).not.toContain('aria-label="移除路径"');
});

it("保留多路径删除、多目标删除和按权重计算的流量占比", () => {
  const html = renderDialog({
    route: {
      ...route,
      rules: [
        { path: "/", pathHandling: "preserve" },
        { path: "/api", pathHandling: "strip_prefix" },
      ],
      upstreams: [
        { ...route.upstreams[0], weight: 3 },
        {
          id: "target-backup",
          name: "备用服务",
          protocol: "https",
          address: "192.0.2.21",
          port: 8443,
          weight: 1,
        },
      ],
    },
  });
  expect(html.match(/data-removable="true"/g)).toHaveLength(2);
  expect(html.match(/aria-label="移除路径"/g)).toHaveLength(2);
  expect(html).toContain("备用服务");
  expect(html).toContain("192.0.2.21");
  expect(html).toContain("75%");
  expect(html).toContain("25%");
  expect(html.match(/aria-label="移除"/g)).toHaveLength(2);
});

it("等待选择已有入口时保留原宽度并禁用保存", () => {
  const html = renderDialog({
    route: undefined,
    entries: [route],
    prefill: {
      applicationId: route.applicationId,
      applicationName: route.applicationName,
      upstreams: route.upstreams,
    },
    chooseRequired: true,
  });
  expect(html).toContain('data-width="min(94vw, 760px)"');
  expect(html).toContain("填入哪个入口");
  const footer = html.match(/<footer>(.*?)<\/footer>/)?.[1] ?? "";
  expect(footer).toContain('disabled=""');
  expect(footer).toContain("保存草稿");
  expect(html).not.toContain("ops-gateway-route-form__identity");
});
