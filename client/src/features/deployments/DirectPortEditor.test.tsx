import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationRuntime, ContainerPort } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { DirectPortEditor } from "./DirectPortEditor";

const port: ContainerPort = {
  name: "cache",
  protocol: "tcp",
  targetPort: 6379,
  publishedPort: 8084,
};

const endpoint = {
  name: "cache",
  protocol: "tcp" as const,
  containerPort: 6379,
  publishedHost: "192.0.2.11",
  publishedPort: 8084,
  publishedVerified: true,
};

function render(
  ports: ContainerPort[],
  runtimePorts: ApplicationRuntime["services"][number]["ports"],
) {
  const client = new QueryClient();
  client.setQueryData(["application-runtime", "demo"], { services: [{ ports: runtimePorts }] });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <DirectPortEditor
            applicationId="demo"
            disabled={false}
            config={{ containerConfig: { ports } }}
            onSaved={vi.fn()}
            onDraftChange={vi.fn()}
          />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
}

describe("直连端口", () => {
  it("多个端口共用一组实际地址和部署提示，保留编辑与自动化入口", () => {
    const html = render([port, { name: "web", protocol: "http", targetPort: 80 }], [endpoint]);
    expect(html).toContain('data-ops-guide-open="application.published-ports"');
    expect(html).toContain('data-ops-guide-field="publishedPorts.port:cache"');
    expect(html).toContain('data-ops-guide-field="publishedPorts.port:web"');
    expect(html).toMatch(
      /cache · 6379\/TCP.*web · 80\/HTTP.*<h4>实际运行地址<\/h4>.*保存后需重新部署/u,
    );
    expect(html).toContain('aria-label="复制实际运行地址 tcp://192.0.2.11:8084"');
  });

  it("已确认的 IPv6 地址只加一对方括号，跨记录去重并排除未验证地址", () => {
    const html = render(
      [],
      [
        { ...endpoint, publishedHost: "2001:db8::1" },
        { ...endpoint, publishedHost: "[2001:db8::1]" },
        { ...endpoint, publishedVerified: false },
      ],
    );
    expect(html.match(/<code>/gu)).toHaveLength(1);
    expect(html).toContain("<code>tcp://[2001:db8::1]:8084</code>");
    expect(html).not.toContain("192.0.2.11");
    expect(html).not.toContain("data-ops-guide-open");
    expect(html).not.toContain("保存后需重新部署");
  });

  it("没有已确认的运行地址时只展示空状态，没有配置和地址时隐藏整组", () => {
    const html = render([port], []);
    expect(html).toContain("尚无已确认的直连地址");
    expect(html).not.toContain("ops-copy-button");
    expect(render([], [])).not.toContain("直连端口");
  });
});
