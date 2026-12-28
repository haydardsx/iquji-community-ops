import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { GeneralSettingsSection } from "./GeneralSettingsSection";

function renderWithQuery(
  locale: "zh-CN" | "en-US" = "zh-CN",
  publicBaseUrl = "http://127.0.0.1:18080",
  connected = true,
) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["local-config"], {
    controlPlane: {
      hostname: "ops.local",
      apiHost: "127.0.0.1",
      apiPort: 18080,
      publicBaseUrl,
      dataDirectory: "./state/ops-data",
      version: "0.2.1",
    },
  });
  queryClient.setQueryData(["control-plane-health"], { ok: connected });

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <GeneralSettingsSection />
    </QueryClientProvider>,
    locale,
  );
}

it("通用设置提供地址和目录复制操作，桌面回环地址只显示一次", () => {
  const html = renderWithQuery("zh-CN", "http://127.0.0.1:18080");
  expect(html).toContain(">通用设置</h1>");
  expect(html).toContain("ops-settings-reference ops-general-settings");
  expect(html).toContain("控制面");
  expect(html).toContain("ops-general-version");
  expect(html).toContain("0.2.1");
  expect(html).toContain("127.0.0.1:18080");
  expect(html).toContain('aria-label="复制本地服务地址"');
  expect(html).not.toContain("外部访问地址");
  expect(html).not.toContain("公网访问基地址");
  expect(html).toContain("./state/ops-data");
  expect(html).toContain('aria-label="复制数据目录"');
  expect(html).toContain('data-ops-guide-action="release.check"');
  expect(html).toContain("本地服务");
  expect(html).toContain('ops-general-service" data-tone="success">iquops-server');
  expect(html).toContain("iquops-worker");
  expect(html).toContain('ops-general-status" data-tone="success">已连接');
  expect(html).toContain('ops-general-status" data-tone="neutral">桌面托管');
  expect(html).toContain("重新检查");
  expect(html).not.toContain("重新启动服务");
});

it("控制面未连接时状态点同步更新，保留工作进程的托管状态", () => {
  const html = renderWithQuery("zh-CN", undefined, false);
  expect(html).toContain('ops-general-service" data-tone="neutral">iquops-server');
  expect(html).toContain("未连接");
  expect(html).not.toContain("已连接");
  expect(html).toContain("桌面托管");
});

it("存在独立外部访问地址时正常展示", () => {
  const html = renderWithQuery("zh-CN", "https://ops.example.test");
  expect(html).toContain("外部访问地址");
  expect(html).toContain("https://ops.example.test");
});

it("通用设置支持英文显示", () => {
  const html = renderWithQuery("en-US", "https://ops.example.test");
  expect(html).toContain(">General</h1>");
  expect(html).toContain("Control Plane");
  expect(html).toContain("External URL");
  expect(html).toContain("Local Services");
  expect(html).toContain("Connected");
  expect(html).toContain("Managed by desktop");
});

it("外部访问地址保留完整提示和复制入口，页面只展示简写", () => {
  const url = "https://example.org/operations/control/production";
  const html = renderWithQuery("zh-CN", url);
  expect(html).toContain(`role="tooltip">${url}</span>`);
  expect(html).not.toContain(`>${url}</code>`);
  expect(html).toContain('aria-label="复制外部访问地址"');
});
