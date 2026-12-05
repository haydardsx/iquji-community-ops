import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { certificateAccountEmailRequired } from "@/contracts/certificate-accounts";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { CertificateSidebar } from "./CertificateSidebar";
import { certificateAccountEmail } from "./certificate-account-display";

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

  it("旧配置缺少 provider 时按原默认选择判断，不猜测联系邮箱", () => {
    expect(certificateAccountEmailRequired({})).toBe(false);
    expect(
      certificateAccountEmailRequired({ directoryUrl: "https://ca.example.invalid/directory" }),
    ).toBe(true);
    expect(certificateAccountEmail({ config: {} }, (key) => key)).toBe(
      "certificateAccount.noContactEmail",
    );
  });

  it("签发账户为空时不再展示多余安装引导提示", () => {
    const client = new QueryClient();
    client.setQueryData(["domains"], { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], { items: [] });
    client.setQueryData(["servers"], { items: [] });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CertificateSidebar tab="accounts" onSelect={vi.fn()} onCreateAccount={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(html).toContain("签发账户");
    expect(html).not.toContain("在“服务器与实例”中安装证书实例后，配置签发账户。");
  });
});
