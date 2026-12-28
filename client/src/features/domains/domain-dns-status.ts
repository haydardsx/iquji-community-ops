import type { DomainDNSCheck } from "@/contracts/types";

/** 域名可以指向多台服务器，只有不属于任何已关联服务器的解析地址才算多余。 */
export function domainDnsStatus(
  check: DomainDNSCheck | undefined,
  serverId: string,
  failed: boolean,
) {
  const binding = check?.bindings.find((item) => item.serverId === serverId);
  if (failed || !binding) {
    return {
      state: failed ? "failed" : "checking",
      label: failed ? "domainServer.checkFailed" : "domainServer.checking",
      records: [],
      extra: [],
    } as const;
  }
  const expected = new Set(check?.bindings.flatMap((item) => item.expectedAddresses));
  const extra =
    check?.status === "mismatch" ? check.observedAddresses.filter((ip) => !expected.has(ip)) : [];
  const mismatch = binding.status === "mismatch" || extra.length > 0;
  const matched = binding.status === "matched" && !mismatch;
  return {
    state: matched ? "matched" : mismatch ? "mismatch" : "unresolvable",
    label: matched
      ? "domainServer.match"
      : mismatch
        ? "domainServer.mismatch"
        : "domainServer.unresolvable",
    records: binding.expectedAddresses.map((ip) => (ip.includes(":") ? "AAAA " : "A ") + ip),
    extra,
  } as const;
}
