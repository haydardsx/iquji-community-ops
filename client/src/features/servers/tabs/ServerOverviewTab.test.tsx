import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { SecretAsset, Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { ServerOverviewTab } from "./ServerOverviewTab";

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
  });
});
