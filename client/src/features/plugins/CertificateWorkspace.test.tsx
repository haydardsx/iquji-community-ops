import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { pluginQueryKey } from "./api";
import { CertificateDetailDrawer } from "./CertificateDetailDrawer";
import { CertificateWorkspace } from "./CertificateWorkspace";

vi.mock("@/features/plugins/CertificateDetailDrawer", () => ({
  CertificateDetailDrawer: vi.fn(() => null),
}));
vi.mock("@/features/domains/EntityDialog", () => ({ CertificateDialog: () => null }));
vi.mock("@/shared/operations/use-confirmed-operation", () => ({
  useConfirmedOperation: () => ({ isPending: false }),
}));

const certificate = {
  id: "certificate_example",
  name: "示例证书",
  domains: ["example.com"],
  signingPluginInstanceId: "account_example",
  status: "active",
};

describe("证书日志深链", () => {
  it.each([
    undefined,
    "run_example",
  ])("operationId=%s 时只让所选详情或日志占据前景，保留域名和账户上下文", (operationId) => {
    const client = new QueryClient();
    client.setQueryData(["certificates"], { items: [certificate] });
    client.setQueryData(["domains"], { items: [{ id: "domain_example", name: "example.com" }] });
    client.setQueryData(["servers"], { items: [] });
    client.setQueryData(["resolvers"], { items: [] });
    client.setQueryData(["ingresses"], { items: [] });
    client.setQueryData([...pluginQueryKey, "instances"], {
      items: [{ id: "account_example", pluginId: "iquops-cert", config: {}, version: "1.0.0" }],
    });
    vi.mocked(CertificateDetailDrawer).mockClear();
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <IqujiOverlayProvider>
          <IqujiNotificationProvider closeLabel="关闭通知">
            <CertificateWorkspace
              certificateId={certificate.id}
              domainId="domain_example"
              instanceId="account_example"
              operationId={operationId}
            />
          </IqujiNotificationProvider>
        </IqujiOverlayProvider>
      </QueryClientProvider>,
    );
    expect(vi.mocked(CertificateDetailDrawer).mock.lastCall?.[0].certificate).toEqual(
      operationId ? undefined : certificate,
    );
  });
});
