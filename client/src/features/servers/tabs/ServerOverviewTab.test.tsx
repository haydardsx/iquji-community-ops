import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { SecretAsset, Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ServerOverviewTab } from "./ServerOverviewTab";
import { ServerRuntimeFacts } from "./ServerRuntimeFacts";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouter: () => undefined,
}));

const timestamp = "2026-01-01T00:00:00Z";

const sampleServer: Server = {
  id: "srv_1",
  name: "edge-node",
  publicHost: "192.0.2.10",
  port: 22,
  sshUser: "root",
  secretAssetIds: ["sec_1"],
  platformProfile: {
    osId: "centos",
    osVersion: "7",
    architecture: "x86_64",
    packageManager: "yum",
    serviceManager: "systemd",
  },
  health: { status: "online", metrics: { ssh: true, docker: true } },
  createdAt: timestamp,
  updatedAt: timestamp,
};

const sampleSecret: SecretAsset = {
  id: "sec_1",
  name: "edge-ssh-key",
  assetType: "ssh_key",
  materialKind: "ssh_private_key",
  materialStatus: "available",
  fingerprint: "aa11bb22cc33",
  createdAt: timestamp,
  updatedAt: timestamp,
};

describe("ServerOverviewTab 服务器凭据", () => {
  it("按操作系统、包管理器和 SSH 端点分列呈现主机信息", () => {
    const html = renderToStaticMarkup(
      <ServerRuntimeFacts server={{ ...sampleServer, port: 2222, sshUser: "deploy" }} />,
    );
    expect(html).toContain('aria-label="系统信息"');
    expect(html.match(/<article /g)).toHaveLength(3);
    expect(html).toContain("CentOS 7");
    expect(html).toContain("x86_64");
    expect(html).toContain("yum / systemd");
    expect(html).toContain("SYSTEMD");
    expect(html).toContain("SSH 端点");
    expect(html).toContain("PORT 2222");
    expect(html).toContain("192.0.2.10");
    expect(html).toContain("deploy");
  });

  it("缺少平台资料时显示未探测，SSH 端点与默认连接参数保持一致", () => {
    const html = renderToStaticMarkup(
      <ServerRuntimeFacts
        server={{
          ...sampleServer,
          platformProfile: undefined,
          port: undefined,
          sshUser: undefined,
        }}
      />,
    );
    expect(html).toContain("未探测");
    expect(html).toContain("PORT 22");
    expect(html).toContain("root");
    expect(html).not.toContain("SYSTEMD");
  });

  it("展示实际绑定的 SSH 密钥并保留选择入口", () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ServerOverviewTab server={sampleServer} secrets={[sampleSecret]} onChanged={vi.fn()} />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain("选择密钥");
    expect(html).toContain("edge-ssh-key");
    expect(html).toContain("查看密钥");
    expect(html).toContain("材料就绪");
  });

  it("展示服务器运行环境，并保持页面不出现插件业务关联", () => {
    const fingerprint = `SHA256:${"ab".repeat(21)}Q`;
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭">
            <ServerOverviewTab
              server={sampleServer}
              secrets={[{ ...sampleSecret, fingerprint }]}
              onChanged={vi.fn()}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
    expect(html).toContain("03</span>运行环境</h2>");
    expect(html).not.toContain("ops-surface");
    expect(html).not.toMatch(/关联项目|承载|插件实例|受管部署/);
    expect(html).not.toContain(`role="tooltip">${fingerprint}<`);
    expect(html).toContain(`>${fingerprint}<`);
  });
});
