import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it } from "vitest";
import type { Domain, DomainDNSCheck, Server } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { DomainServerBindingDetails } from "./DomainServerBindingDetails";

const domain: Domain = {
  id: "domain-one",
  name: "app.example.test",
  serverIds: ["server-one"],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const server: Server = {
  id: "server-one",
  name: "入口服务器",
  publicHost: "192.0.2.10",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const check: DomainDNSCheck = {
  domainId: domain.id,
  domainName: domain.name,
  status: "matched",
  observedAddresses: [server.publicHost],
  bindings: [
    {
      serverId: server.id,
      serverName: server.name,
      publicHost: server.publicHost,
      status: "matched",
      expectedAddresses: [server.publicHost],
      observedAddresses: [server.publicHost],
    },
  ],
  checkedAt: "2026-01-01T00:00:00Z",
};

function renderDetails(selected: Domain, servers: Server[], result: DomainDNSCheck) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["domain-dns-check", selected.id], result);
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <DomainServerBindingDetails domain={selected} servers={servers} />
    </QueryClientProvider>,
  );
}

it("域名详情只展示关联服务器与 DNS 状态，并保留手动核验", () => {
  const html = renderDetails(domain, [server], check);
  expect(html).toContain("入口服务器");
  expect(html).toContain("192.0.2.10");
  expect(html).toContain("解析正确");
  expect(html).toContain('data-ops-guide-domain-check="domain-one"');
  expect(html).not.toContain("<select");
  expect(html).not.toContain("保存");
});

it("多台服务器分别显示解析状态，整个域名仅有一个核验入口", () => {
  const backup = { ...server, id: "server-two", name: "备用服务器", publicHost: "2001:db8::2" };
  const html = renderDetails({ ...domain, serverIds: [server.id, backup.id] }, [server, backup], {
    ...check,
    status: "mismatch",
    bindings: [
      ...check.bindings,
      {
        serverId: backup.id,
        serverName: backup.name,
        publicHost: backup.publicHost,
        status: "mismatch",
        expectedAddresses: [backup.publicHost],
        observedAddresses: check.observedAddresses,
      },
    ],
  });

  expect(html).toContain(server.name);
  expect(html).toContain(backup.name);
  expect(html).toContain("解析正确");
  expect(html).toContain("解析不匹配");
  expect(html).toContain("AAAA 2001:db8::2");
  expect(html.match(/data-ops-guide-domain-check="domain-one"/g)).toHaveLength(1);
  expect(html.match(/核验解析/g)).toHaveLength(1);
});

it("缺失公网地址时展示占位符和核对提示", () => {
  const html = renderDetails(domain, [{ ...server, publicHost: "" }], {
    ...check,
    status: "unresolvable",
    observedAddresses: [],
    bindings: [
      {
        ...check.bindings[0],
        publicHost: "",
        status: "unresolvable",
        expectedAddresses: [],
        observedAddresses: [],
      },
    ],
  });

  expect(html).toContain("—");
  expect(html).toContain("请先核对服务器的公网地址");
  expect(html).not.toContain("解析正确");
});

it("解除全部关联后隐藏缓存的解析结果和核验入口", () => {
  const html = renderDetails({ ...domain, serverIds: [] }, [server], check);
  expect(html).toContain("暂无关联服务器");
  expect(html).not.toContain("解析正确");
  expect(html).not.toContain("data-ops-guide-domain-check");
  expect(html).not.toContain("核验解析");
});
