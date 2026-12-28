import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { CertificateDialog } from "@/features/domains/EntityDialog";
import { SECRET_ASSETS_QUERY_KEY } from "@/features/secrets/api";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { CertificateAccountDialog } from "./CertificateAccountDialog";

vi.mock("@iquji-community/web-component", async (original) => ({
  ...(await original<typeof import("@iquji-community/web-component")>()),
  IqujiDialog: ({ children, className }: { children: ReactNode; className?: string }) => (
    <section className={className}>{children}</section>
  ),
}));
vi.mock("@/shared/ui/expandable-form-dialog", () => ({
  ExpandableFormDialog: ({
    children,
    className,
    actions,
  }: {
    children: ReactNode;
    className?: string;
    actions?: ReactNode;
  }) => (
    <section className={className}>
      {children}
      {actions}
    </section>
  ),
}));
vi.mock("@/features/domains/use-entity-editor-guard", () => ({
  useEntityEditorGuard: () => ({ close: vi.fn(), confirmation: null }),
}));
vi.mock("@/shared/desktop/automation-controls", () => ({ useAutomationForm: vi.fn() }));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false, submit: vi.fn() }),
}));
vi.mock("@/shared/ui/use-operation-feedback", () => ({
  useOperationNotice: () => vi.fn(),
  useOperationError: vi.fn(),
}));

function render(children: ReactNode) {
  const client = new QueryClient();
  client.setQueryData(SECRET_ASSETS_QUERY_KEY, { items: [] });
  client.setQueryData([...pluginQueryKey, "instances"], { items: [] });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  );
}

it("编辑证书将名称、域名、签发实例与续期说明排成单列字段", () => {
  const html = render(
    <CertificateDialog
      open
      certificate={{
        id: "cert-example",
        name: "示例证书",
        domains: ["app.example.test"],
        signingOwnerId: "owner-example",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      }}
      domains={[]}
      servers={[]}
      onOpenChange={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  expect(html).toContain('class="ops-certificate-editor-dialog"');
  expect(html).toContain('class="ops-form-stack ops-certificate-editor"');
  expect(html).toContain("证书名称");
  expect(html).toContain("需要 HTTPS 的域名");
  expect(html).toContain("签发实例");
  expect(html).toContain('class="ops-certificate-form-notice"');
  expect(html).toContain("请先解除证书绑定并释放当前负责人");
});

it("使用中的签发账户保留姓名编辑和配置锁定，提示与表单使用独立分区", () => {
  const html = render(
    <CertificateAccountDialog
      account={{
        id: "account-example",
        name: "示例签发账户",
        config: {
          provider: "letsencrypt",
          email: "ops@example.test",
          termsAccepted: true,
          eabEnabled: false,
        },
        hostBindings: [],
        inUse: true,
      }}
      onClose={vi.fn()}
    />,
  );
  expect(html).toContain('class="ops-form-dialog ops-certificate-account-dialog"');
  expect(html).toContain('class="ops-form-stack ops-certificate-account-editor"');
  expect(html).toContain('class="ops-certificate-form-notice"');
  expect(html).toContain("此账户正在使用，仅可修改名称");
  expect(html).toContain('value="示例签发账户"');
  expect(html).toMatch(/<fieldset[^>]*disabled/);
  expect(html).toContain("ACME 账户邮箱");
  expect(html).toContain("External Account Binding");
});
