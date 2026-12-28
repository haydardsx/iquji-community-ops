import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { CertificateDialog } from "@/features/domains/EntityDialog";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { CertificateDetailDrawer } from "./CertificateDetailDrawer";
import { CertificateWorkspace } from "./CertificateWorkspace";
import { certificateAccountsQueryKey } from "./certificate-accounts-api";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/features/plugins/CertificateDetailDrawer", () => ({
  CertificateDetailDrawer: vi.fn(() => null),
}));
vi.mock("@/features/domains/EntityDialog", () => ({ CertificateDialog: vi.fn(() => null) }));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false }),
}));

const certificate = {
  id: "certificate_example",
  name: "示例证书",
  domains: ["example.com"],
  signingPluginInstanceId: "account_example",
  status: "active",
};

describe("证书日志深链", () => {
  it.each([
    undefined,
    "run_example",
  ])("operationId=%s 时只让所选详情或日志占据前景，保留域名和账户上下文", (operationId) => {
    const client = new QueryClient();
    client.setQueryData(["certificates"], { items: [certificate] });
    client.setQueryData(["domains"], {
      items: [{ id: "domain_example", name: "example.com", serverIds: ["server_example"] }],
    });
    client.setQueryData(["servers"], {
      items: [{ id: "server_example", name: "示例服务器", publicHost: "192.0.2.10" }],
    });
    client.setQueryData(["resolvers"], { items: [] });
    client.setQueryData(["ingresses"], { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], {
      items: [
        {
          id: "account_example",
          pluginId: "iquops-cert",
          serverId: "server_example",
          config: {},
          version: "1.0.0",
        },
      ],
    });
    vi.mocked(CertificateDetailDrawer).mockClear();
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭通知">
            <CertificateWorkspace
              certificateId={certificate.id}
              domainId="domain_example"
              serverId="server_example"
              instanceId="account_example"
              operationId={operationId}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
    expect(vi.mocked(CertificateDetailDrawer).mock.lastCall?.[0].certificate).toEqual(
      operationId ? undefined : certificate,
    );
  });
});

describe("证书签发工作区按域名关联显示", () => {
  function render(serverId?: string, certificateId?: string, domainId?: string) {
    const client = new QueryClient();
    const domain = { id: "domain_a", name: "alpha.example.test", serverIds: ["a"] };
    client.setQueryData(["domain-dns-check", domain.id], {
      status: "matched",
      observedAddresses: ["192.0.2.10"],
      bindings: [{ serverId: "a", status: "matched", expectedAddresses: ["192.0.2.10"] }],
    });
    const other = {
      id: "domain_b",
      name: "beta.example.test",
      serverIds: ["b"],
      certificateId: certificate.id,
    };
    client.setQueryData(["certificates"], {
      items: [
        { ...certificate, domains: [domain.name, other.name], status: "valid" },
        {
          ...certificate,
          id: "extra",
          name: "另一个域名的证书",
          domains: ["extra.example.test"],
          status: "failed",
        },
        { ...certificate, id: "other", name: "其他证书", domains: [other.name] },
      ],
    });
    client.setQueryData(["domains"], {
      items: [
        domain,
        other,
        { id: "domain_extra", name: "extra.example.test", serverIds: ["a"] },
        { id: "domain_blank", name: "blank.example.test", serverIds: ["b"] },
        { id: "unused", name: "unused.example.test", serverIds: [] },
      ],
    });
    client.setQueryData(["servers"], {
      items: [
        { id: "a", name: "入口 A" },
        { id: "b", name: "入口 B" },
        { id: "c", name: "入口 C" },
      ],
    });
    client.setQueryData(["resolvers"], { items: [] });
    client.setQueryData(["ingresses"], { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], {
      items: [
        {
          id: "gw_b",
          pluginId: "iquops-tinyslb",
          status: "running",
          serverId: "b",
          config: { driver: "traefik" },
          health: { status: "healthy" },
        },
        {
          id: "cert_a",
          pluginId: "iquops-cert",
          status: "running",
          serverId: "a",
          config: {},
          health: { status: "healthy" },
        },
        {
          id: "cert_b",
          pluginId: "iquops-cert",
          status: "running",
          serverId: "b",
          config: {},
          health: { status: "healthy" },
        },
      ],
    });
    vi.mocked(CertificateDialog).mockClear();
    vi.mocked(CertificateDetailDrawer).mockClear();
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭通知">
            <CertificateWorkspace
              serverId={serverId}
              certificateId={certificateId}
              domainId={domainId}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
  }
  it("已验证且解析匹配的域名使用成功状态，异常证书单独显示", () => {
    const html = render("a");
    expect(html).toContain("证书与域名");
    expect(html).toContain("2 张证书 · 2 个域名");
    expect(html).toContain("解析正确");
    expect(html).toContain('data-state="verified"');
    expect(html).toContain('data-state="warning"');
    expect(html).toContain('data-ops-guide-action="certificate.create"');
    expect(html).toContain('class="ops-certificate-toolbar__tools"');
    expect(html).toContain('class="ops-certificate-toolbar__search"');
    expect(html).toContain('class="ops-certificate-toolbar__owner"');
    expect(html).not.toContain('class="ops-asset-list__actions"');
  });
  it("同域名多张证书共享一次解析核验，没有证书的域名仍可查看", () => {
    const html = render("b");
    expect(html.match(/data-ops-guide-domain="domain_b"/g)).toHaveLength(1);
    expect(html).toContain("示例证书");
    expect(html).toContain("其他证书");
    expect(html).toContain("blank.example.test");
    expect(html).toContain("未绑定证书");
    expect(html).toContain('data-state="idle"');
  });
  it("多域名证书只展示当前服务器的域名，签发入口不借用其他服务器的网关", () => {
    const html = render("a", certificate.id);
    expect(html).toContain("alpha.example.test");
    expect(html).not.toContain("beta.example.test");
    expect(html).not.toContain("unused.example.test");
    expect(html).not.toContain("其他证书");
    expect(html).not.toContain("domain-bind=");
    const editor = vi.mocked(CertificateDialog).mock.lastCall?.[0];
    expect(editor?.domains.map((item) => item.id)).toEqual(["domain_a", "domain_extra"]);
    expect(editor?.servers.map((item) => item.id)).toEqual(["a"]);
    expect(editor?.gatewayReady).toBe(false);
    expect(vi.mocked(CertificateDetailDrawer).mock.lastCall?.[0].boundElsewhere).toBe(true);
    expect(
      vi.mocked(CertificateDetailDrawer).mock.lastCall?.[0].linkedDomains.map((item) => item.id),
    ).toEqual(["domain_a"]);
  });
  it("按域名筛选证书时，其他关联域名仍显示真实签发状态", () => {
    const html = render("a", certificate.id, "domain_a");
    expect(html).toContain("extra.example.test");
    expect(html).toContain("签发失败");
    expect(html).not.toContain("另一个域名的证书");
    expect(html).not.toContain("暂无证书");
    render("b");
    expect(vi.mocked(CertificateDialog).mock.lastCall?.[0].gatewayReady).toBe(true);
  });
  it("默认选择第一台服务器，未安装时隐藏域名和证书布局", () => {
    const firstServer = render();
    expect(firstServer).toContain("入口 A");
    expect(firstServer).toContain("alpha.example.test");
    expect(firstServer).toContain("示例证书");
    const empty = render("c");
    expect(empty).toContain("安装签发实例");
    expect(empty).not.toContain("管理域名");
    expect(empty).not.toContain("certificate.create");
    expect(empty).not.toContain("alpha.example.test");
    expect(empty).not.toContain("示例证书");
  });
  it("证书深链根据域名定位服务器，明确的失效目标不自动回退", () => {
    expect(render(undefined, "other")).toContain("beta.example.test");
    expect(render("gone", "other")).toContain("指定的服务器不可用");
  });
});

it("签发账户详情展示账户身份、ACME 状态和签发实例地址，不显示其他账户的实例", () => {
  const client = new QueryClient();
  client.setQueryData(certificateAccountsQueryKey, {
    items: [
      {
        id: "account",
        name: "默认签发账户",
        config: { provider: "letsencrypt", email: "ops@example.test" },
      },
    ],
  });
  client.setQueryData([...pluginQueryKey, "instances"], {
    items: ["account", "other"].map((id) => ({
      id: `signer-${id}`,
      pluginId: "iquops-cert",
      status: "running",
      serverId: id,
      config: { certificateAccountId: id },
      version: "1.0.0",
    })),
  });
  client.setQueryData(["servers"], {
    items: [
      { id: "account", name: "入口 A", publicHost: "192.0.2.10" },
      { id: "other", name: "入口 B", publicHost: "192.0.2.11" },
    ],
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <CertificateWorkspace accountId="account" tab="accounts" />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
  expect(html).toContain("ops@example.test");
  expect(html).toContain("使用签发机构默认地址");
  expect(html).toContain("未接受");
  expect(html).toContain("未启用");
  expect(html).toContain("192.0.2.10 · v1.0.0");
  expect(html).not.toContain("192.0.2.11");
  expect(html).toContain("查看证书");
});
