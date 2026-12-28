import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { certificateAccountEmailRequired } from "@/contracts/certificate-accounts";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { CertificateSidebar } from "./CertificateSidebar";
import { certificateAccountEmail } from "./certificate-account-display";
import { certificateAccountsQueryKey } from "./certificate-accounts-api";

describe("CertificateSidebar 证书侧栏", () => {
  it.each([
    ["letsencrypt", false],
    ["letsencrypt-staging", false],
    ["zerossl", true],
    ["custom", true],
    ["buypass", true],
  ])("%s 的空邮箱要求保持与签发机构一致", (provider, required) => {
    const config = { provider, email: "" };
    expect(certificateAccountEmailRequired(config)).toBe(required);
    expect(certificateAccountEmail({ config }, (key) => key)).toBe(
      required ? "certificateSidebar.emailMissing" : "certificateAccount.noContactEmail",
    );
    expect(
      certificateAccountEmail(
        { config: { ...config, email: "ops@example.invalid" } },
        (key) => key,
      ),
    ).toBe("ops@example.invalid");
  });

  it("账户按已保存的资产列出，签发实例只用于显示服务器状态", () => {
    const client = new QueryClient();
    client.setQueryData(certificateAccountsQueryKey, {
      items: [
        {
          id: "account",
          name: "生产签发",
          config: { provider: "letsencrypt", email: "ops@example.test" },
        },
      ],
    });
    client.setQueryData([...pluginQueryKey, "instances"], {
      items: [
        {
          id: "first",
          pluginId: "iquops-cert",
          serverId: "a",
          status: "running",
          config: { certificateAccountId: "account" },
        },
        {
          id: "second",
          pluginId: "iquops-cert",
          serverId: "b",
          status: "running",
          config: { provider: "custom", email: "inline@example.test" },
        },
      ],
    });
    client.setQueryData(["servers"], {
      items: [
        { id: "a", name: "入口一" },
        { id: "b", name: "入口二" },
      ],
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CertificateSidebar
          tab="accounts"
          accountId="account"
          onSelect={vi.fn()}
          onCreateAccount={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain("入口一");
    expect(html).toContain("入口二");
    expect(html).toContain("生产签发");
    expect(html).toContain("ops@example.test");
    expect(html).not.toContain("inline@example.test");
    expect(html.match(/data-ops-guide-account=/g)).toHaveLength(1);
  });

  it("签发账户为空时不再展示多余安装引导提示", () => {
    const client = new QueryClient();
    client.setQueryData(certificateAccountsQueryKey, { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], { items: [] });
    client.setQueryData(["servers"], { items: [] });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CertificateSidebar tab="accounts" onSelect={vi.fn()} onCreateAccount={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(html).toContain("暂无签发账户");
    expect(html).not.toContain("在“服务器与实例”中安装证书实例后，配置签发账户。");
  });
});
