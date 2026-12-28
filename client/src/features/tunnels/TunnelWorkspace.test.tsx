import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { FrpTunnel } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { TunnelDetail } from "./TunnelDetail";
import { TunnelGrid } from "./TunnelGrid";

vi.mock("@/shared/operations/operation-tracker", () => ({ useOperationTracker: () => vi.fn() }));

const tunnel: FrpTunnel = {
  id: "tunnel_demo",
  name: "预览站点",
  serverId: "server_demo",
  frpsBindPort: 7000,
  mappings: [
    {
      name: "站点前端",
      targetType: "local_service",
      localHost: "127.0.0.1",
      localPort: 8080,
      publicScheme: "https",
      publicUrl: "https://preview.example.com",
    },
  ],
  status: "running",
  lastRunAt: "2026-01-01T00:08:00Z",
  gatewayServerId: "gateway_example",
  runCount: 1,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

it("在网格中区分选中隧道与并列项，保留控制端口与活动限制", () => {
  const markup = renderToStaticMarkup(
    <TunnelGrid
      tunnels={[tunnel, { ...tunnel, id: "another", name: "预览接口", status: "stopped" }]}
      selectedId={tunnel.id}
      canCreate={false}
      occupied
      loaded
      loading={false}
      onCreate={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  expect(markup.match(/aria-current="true"/g)).toHaveLength(1);
  expect(markup).toContain("预览站点 · 控制端口 7000");
  expect(markup).toContain("预览接口");
  expect(markup).toContain("1 条映射");
  expect(markup).toContain("每台服务器只能有一个活动隧道");
  expect(markup).toContain('data-ops-guide-open="tunnel.create"');
});

it("详情保留四个可定位标签和运行锁定提示，概览直接列出映射", () => {
  const client = new QueryClient();
  client.setQueryData(["tunnel-detail", tunnel.id], tunnel);
  const markup = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <TunnelDetail tunnel={tunnel} onChanged={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
  );
  expect(markup.match(/aria-controls="tunnel-tab-panel"/g)).toHaveLength(4);
  expect(markup).toContain('aria-labelledby="ops-tunnel-tab-overview"');
  expect(markup).not.toContain("iquji-tabs--segmented");
  expect(markup).toContain('data-ops-guide-object="tunnel_demo"');
  expect(markup).toMatch(/<button[^>]*data-ops-guide-open="tunnel.edit"[^>]*disabled/);
  expect(markup).toContain("运行期间不能修改配置或删除隧道");
  expect(markup).toContain("运行历史 (1)");
  expect(markup).toContain("站点前端");
  expect(markup).toContain('href="https://preview.example.com"');
  expect(markup).not.toContain("控制端口");
  const headerRow = markup.match(
    /ops-tunnel-header__title-row[\s\S]*?ops-tunnel-header__actions/,
  )?.[0];
  expect(headerRow).toContain("ops-tunnel-header__last-run");
  expect(headerRow).toContain("最近运行");
  const metaRow = markup.match(/class="ops-tunnel-meta"[\s\S]*?<\/header>/)?.[0];
  expect(markup).not.toContain("入口网关");
  expect(markup).not.toContain("gateway_example");
  expect(metaRow).toContain("ops-tunnel-config-note");
  expect(metaRow).not.toContain("最近运行");
});
