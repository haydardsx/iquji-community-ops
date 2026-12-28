import { IqujiDialog, type IqujiDialogProps } from "@iquji-community/web-component";
import { expect, it, vi } from "vitest";
import type { PluginInstance } from "@/contracts/plugins";
import type { Certificate, Domain } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { CertificateDetailDrawer } from "./CertificateDetailDrawer";

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: vi.fn(({ open, children, actions, title, className }: IqujiDialogProps) =>
    open ? (
      <section className={className} role="dialog">
        <h1>{title}</h1>
        {children}
        <footer>{actions}</footer>
      </section>
    ) : null,
  ),
}));

vi.mock("@/shared/ui/operation-history", () => ({
  OperationHistoryButton: ({ scope }: { scope: { certificateId: string } }) => (
    <button type="button" data-certificate-id={scope.certificateId}>
      日志
    </button>
  ),
}));

const timestamp = "2026-01-01T00:00:00Z";
const certificate: Certificate = {
  id: "certificate_example",
  name: "示例证书",
  status: "valid",
  createdAt: timestamp,
  updatedAt: timestamp,
};
const owner: PluginInstance = {
  id: "instance_example",
  serverId: "server_example",
  pluginId: "iquops-cert",
  packageId: "package_example",
  version: "1.0.0",
  status: "running",
  config: {},
  permissions: ["certificate-request", "certificate-release"],
};
const domain: Domain = {
  id: "domain_example",
  name: "demo.example.test",
  serverIds: [owner.serverId],
  createdAt: timestamp,
  updatedAt: timestamp,
};

function renderDetail(overrides: Partial<Parameters<typeof CertificateDetailDrawer>[0]> = {}) {
  return renderToStaticMarkup(
    <CertificateDetailDrawer
      certificate={certificate}
      owner={owner}
      gatewayServerIds={[owner.serverId]}
      allServers={[]}
      linkedDomains={[]}
      domainsPending={false}
      domainsError={null}
      gatewayError={null}
      issuerLabel="ACME"
      ownerLabel="示例服务器"
      renewalLabel="已托管"
      onClose={vi.fn()}
      onEdit={vi.fn()}
      onAction={vi.fn()}
      {...overrides}
    />,
  );
}

function actionButton(html: string, action: string) {
  return (
    html
      .match(/<button\b[^>]*>/g)
      ?.find((button) => button.includes(`data-ops-plugin-action="${action}"`)) ?? ""
  );
}

it("证书详情使用标准对话框，标题状态、日志栏和开放分区按参考排列", () => {
  const onClose = vi.fn();
  const html = renderDetail({ onClose });
  const dialog = vi.mocked(IqujiDialog).mock.lastCall?.[0];
  expect(dialog?.size).toBe("md");
  expect(dialog?.width).toBeUndefined();
  expect(dialog?.style).toBeUndefined();
  expect(html).toContain('role="dialog"');
  expect(html).toContain('class="ops-certificate-detail__title"');
  expect(html).toContain("已验证");
  expect(html).toContain(`data-certificate-id="${certificate.id}"`);
  expect(html.indexOf("ops-certificate-detail__toolbar")).toBeLessThan(
    html.indexOf("ops-certificate-detail__content"),
  );
  expect(html.match(/<hr class="ops-certificate-detail__separator"/g)).toHaveLength(3);
  expect(html).toContain("重新签发");
  expect(actionButton(html, "request")).not.toContain("disabled");
  dialog?.onOpenChange?.(false);
  expect(onClose).toHaveBeenCalledOnce();
});

it("证书详情简写并支持复制缺少名称的网关标识，保留完整指纹用于核验", () => {
  const fingerprint = "0123456789abcdef".repeat(4);
  const serverId = "server_demo_gateway_production_east";
  const html = renderDetail({
    certificate: { ...certificate, fingerprint },
    gatewayServerIds: [serverId],
  });
  expect(html).toContain(`<code>${fingerprint}</code>`);
  expect(html).toContain('aria-label="复制证书指纹"');
  expect(html).toContain('aria-label="复制服务器"');
  expect(html).not.toContain(`>${serverId}</code>`);
  expect(html).toContain('class="ops-certificate-detail__facts"');
  expect(html).toContain('class="ops-certificate-detail__section"');
  expect(html).toContain('class="ops-certificate-detail__binding"');
  expect(html).not.toContain('class="ops-plugin-detail-section"');
});

it.each([
  { owner: undefined },
  { owner: { ...owner, requiresReauthorization: true } },
  { owner: { ...owner, status: "stopped" } },
  { owner: { ...owner, permissions: [] } },
  { certificate: { ...certificate, signingReleasedAt: timestamp } },
])("签发操作保留负责人状态和授权检查 %#", (overrides) => {
  expect(actionButton(renderDetail(overrides), "request")).toContain('disabled=""');
});

it.each([
  { domainsPending: true },
  { domainsError: new Error("DOMAIN_LIST_FAILED") },
  { boundElsewhere: true },
  { linkedDomains: [{ ...domain, certificateId: certificate.id }] },
])("存在未确认或仍使用的绑定时禁止删除和释放 %#", (overrides) => {
  const html = renderDetail(overrides);
  const deleteButton = html.match(/<button\b[^>]*ops-certificate-detail__delete[^>]*>/)?.[0];
  expect(deleteButton).toContain('disabled=""');
  expect(actionButton(html, "release")).toContain('disabled=""');
});

it("证书失效时不能新增绑定，既有绑定仍可解除", () => {
  const html = renderDetail({
    certificate: { ...certificate, status: "failed" },
    linkedDomains: [domain, { ...domain, id: "domain_bound", certificateId: certificate.id }],
  });
  const buttons = html.match(/<button\b[^>]*>/g) ?? [];
  expect(
    buttons.find((button) => button.includes('data-ops-guide-action="certificate.bind"')),
  ).toContain('disabled=""');
  expect(
    buttons.find((button) => button.includes('data-ops-guide-action="certificate.unbind"')),
  ).not.toContain("disabled");
});

it("没有负责人时不显示释放操作，验证入口显示真实服务器名称", () => {
  const html = renderDetail({
    owner: undefined,
    allServers: [
      {
        id: owner.serverId,
        name: "示例网关",
        publicHost: "192.0.2.10",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  });
  expect(actionButton(html, "release")).toBe("");
  expect(html).toContain("示例网关");
  expect(html).toContain("HTTP-01");
  expect(html.match(/<hr class="ops-certificate-detail__separator"/g)).toHaveLength(2);
});
