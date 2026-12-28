import { IqujiOverlayProvider } from "@iquji-community/web-component";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { NetworkProxySection } from "./NetworkProxySection";
import { proxyDraft, proxySaveInput } from "./network-proxy";

type ProxyDraft = ComponentProps<typeof NetworkProxySection>["draft"];

function renderProxy(patch: Partial<ProxyDraft> = {}) {
  return renderToStaticMarkup(
    <IqujiOverlayProvider>
      <NetworkProxySection
        draft={{
          mode: "manual",
          url: "http://127.0.0.1:7890",
          hasCredentials: true,
          credentialAction: "keep",
          username: "",
          password: "",
          ...patch,
        }}
        available
        loading={false}
        saving={false}
        saved={false}
        error={null}
        onChange={vi.fn()}
        onSave={vi.fn()}
      />
    </IqujiOverlayProvider>,
  );
}

it.each([
  "direct",
  "system",
  "manual",
] as const)("代理模式 %s 只选中一项，手动模式才显示参数", (mode) => {
  const html = renderProxy({ mode });
  const radios = html.match(/<input\b[^>]*type="radio"[^>]*>/g) ?? [];
  expect(radios).toHaveLength(3);
  expect(radios.filter((radio) => radio.includes("checked="))).toHaveLength(1);
  expect(html.includes('aria-label="代理服务器"')).toBe(mode === "manual");
  expect(html.includes('aria-label="身份验证"')).toBe(mode === "manual");
});

it("本地环回标记只看代理主机名", () => {
  expect(renderProxy()).toContain("本地环回");
  expect(renderProxy({ url: "https://[::1]:7890" })).toContain("本地环回");
  expect(renderProxy({ url: "http://127.0.0.1.example.test" })).not.toContain("本地环回");
});

it("仅设置新凭据时显示用户名和密码输入框", () => {
  expect(renderProxy()).not.toContain('type="password"');
  expect(renderProxy({ credentialAction: "clear" })).not.toContain('type="password"');
  const html = renderProxy({ credentialAction: "replace" });
  expect(html).toContain('aria-label="用户名"');
  expect(html).toContain('type="password"');
});

it("离开手动模式时不提交隐藏的凭据操作或代理地址", () => {
  const draft = {
    ...proxyDraft(),
    url: "http://127.0.0.1:7890",
    username: "demo",
    password: "example",
  };
  for (const credentialAction of ["clear", "replace"] as const) {
    expect(proxySaveInput({ ...draft, mode: "system", credentialAction })).toEqual({
      mode: "system",
      url: null,
      credentials: { action: "keep" },
    });
  }
});
