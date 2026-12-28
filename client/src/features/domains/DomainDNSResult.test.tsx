import { describe, expect, it } from "vitest";
import type { DomainDNSCheck } from "@/contracts/types";
import { renderToStaticMarkup } from "@/test/render";
import { DomainDNSResult } from "./DomainDNSResult";

const ipv4 = "192.0.2.10";
const ipv6 = "2001:db8::20";
function renderDNS(observedAddresses: string[], serverId: string, failed = false) {
  const bindings = [ipv4, ipv6].map((publicHost, index) => ({
    serverId: String(index),
    serverName: `服务器 ${index}`,
    publicHost,
    expectedAddresses: [publicHost],
    observedAddresses,
    status: observedAddresses.includes(publicHost) ? ("matched" as const) : ("mismatch" as const),
  }));
  const check: DomainDNSCheck = {
    domainId: "domain",
    domainName: "www.example.test",
    observedAddresses,
    bindings,
    checkedAt: "2026-01-01T00:00:00Z",
    status:
      observedAddresses.length === 2 && bindings.every((item) => item.status === "matched")
        ? "matched"
        : "mismatch",
  };
  return renderToStaticMarkup(
    <DomainDNSResult serverId={serverId} check={check} failed={failed} />,
  );
}

describe("按所选服务器展示 DNS 核验结果", () => {
  it("已关联另一台服务器的地址不作为多余记录提示", () => {
    expect(renderDNS([ipv4, ipv6], "0")).toContain("解析正确");
    expect(renderDNS([ipv4], "0")).toContain("解析正确");
    const missing = renderDNS([ipv4], "1");
    expect(missing).toContain("AAAA 2001:db8::20");
    expect(missing).not.toContain(ipv4);
  });
  it("额外地址与预期记录分开展示，核验失败不展示上次的成功状态", () => {
    const extra = renderDNS([ipv4, ipv6, "192.0.2.99"], "0");
    expect(extra).toContain("解析不匹配");
    expect(extra).toContain("A 192.0.2.10");
    expect(extra).toContain("192.0.2.99");
    expect(extra).not.toContain(ipv6);
    expect(renderDNS([ipv4, ipv6], "1", true)).not.toContain("解析正确");
  });
});
